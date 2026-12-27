"""Safe, additive authoring bridge for PartScope work orders.

Run as a script in Blender, or install as a legacy add-on. Never resets a scene.
All source geometry lives under ID anchors. Wire guides never enter a release.
"""
bl_info = {"name": "PartScope 工单", "version": (1, 0, 0), "blender": (4, 2, 0),
           "category": "Import-Export", "location": "View 3D > Sidebar > PartScope"}
import bpy
import os
import math
import json
import re
import hashlib
from pathlib import Path
from mathutils import Vector, Matrix
from bpy_extras.io_utils import ImportHelper, ExportHelper
from bpy.props import StringProperty

MM = .001

def position(d, p):
    # glTF (+X right, +Y up, +Z front) => Blender (+X right, +Z up, -Y front).
    return Vector((p["x"] - d["width"] / 2, -p["z"], d["height"] / 2 - p["y"])) * MM

def new_collection(name, parent):
    obj = bpy.data.collections.new(name)
    parent.children.link(obj)
    return obj

def wireframe(root, item, dims, prefix):
    r = item.get("r")
    if r:
        face = [(math.cos(math.tau * i / 64) * r, math.sin(math.tau * i / 64) * r) for i in range(64)]
    else:
        w, h = item["w"] / 2, item["h"] / 2
        face = [(-w, -h), (w, -h), (w, h), (-w, h)]
    n = len(face)
    points = [(x * MM, s * item["d"] / 2 * MM, y * MM) for s in (-1, 1) for x, y in face]
    edges = [(i + k, (i+1) % n + k) for k in (0, n) for i in range(n)]
    edges.extend((i, i+n) for i in range(n) if n == 4 or i % 8 == 0)
    mesh = bpy.data.meshes.new("PS.GUIDE")
    mesh.from_pydata(points, edges, [])
    mesh.update()
    obj = bpy.data.objects.new("PS.GUIDE." + prefix + "." + item["id"], mesh)
    root.objects.link(obj)
    obj.location = position(dims, item)
    obj.rotation_euler.y = math.radians(item.get("angle", 0))
    obj.hide_render = True
    obj.hide_select = True
    obj.display_type = 'WIRE'
    obj["partscopeGuide"] = True
    obj.color = (1, .14, .04, 1) if prefix == "ZONE" else (.25, .70, .92, 1)
    return obj

def make_pad_guides(root, parts, dims):
    """Wire pad extents only. No inferred thickness, solder or copper layer stack."""
    base = [p for p in parts if p["kind"] == "base"]
    if len(base) != 1:
        return
    board = base[0]
    verts, edges, total = [], [], 0
    for p in parts:
        sign = -1 if p.get("side") == "back" else 1
        z = board["z"] + sign * (board["d"] * .5 + .035)
        for pin in p.get("pads", []):
            total += 1
            if total > 100000:
                raise ValueError("焊盘数量超出上限")
            corners = pin.get("corners", [])
            start = len(verts)
            if len(corners) == 4:
                for x,y in corners:
                    verts.append(position(dims, {"x":x,"y":y,"z":z}))
                edges.extend((start+i,start+((i+1)%4)) for i in range(4))
            else:
                for u,v in [(-.08,0),(.08,0),(0,-.08),(0,.08)]:
                    verts.append(position(dims, {"x":pin["x"]+u,"y":pin["y"]+v,"z":z}))
                edges.extend([(start,start+1),(start+2,start+3)])
    if not verts:
        return
    group = new_collection("04 · 焊盘范围", root)
    mesh = bpy.data.meshes.new("PS.GUIDE.PADS")
    mesh.from_pydata(verts, edges, [])
    mesh.update()
    obj = bpy.data.objects.new("PS.GUIDE.PADS",mesh)
    group.objects.link(obj)
    obj["partscopeGuide"] = True
    obj["ps_pad_count"] = total
    obj.hide_render = True
    obj.hide_select = True
    obj.show_in_front = True
    obj.display_type = 'WIRE'
    obj.color = (.08,.85,.75,1)
    group.hide_viewport = True
    root["ps_pad_group"] = group.name

def stock_files(folder, order):
    stock = order.get("stock", {})
    instances = stock.get("entries", [])
    if not instances:
        return {}, []
    models = (folder / "models").resolve()
    if models.parent != folder.resolve() or len(instances) > 30000:
        raise ValueError("器件清单无效")
    sources = {}
    for lock in stock["locks"]:
        key = lock["model"]
        if not re.fullmatch("[0-9a-f]{64}", key):
            raise ValueError("器件指纹无效")
        src = (models / (key + ".glb")).resolve()
        if src.parent != models or not src.is_file() or hashlib.sha256(src.read_bytes()).hexdigest() != key:
            raise ValueError("缺少模型或已更改 " + lock["key"])
        sources[lock["key"]] = src
    allowed = {it["id"]:it["side"] for it in order["parts"]}
    for row in instances:
        if row["key"] not in sources or allowed.get(row["owner"]) != row["side"]:
            raise ValueError("器件安装面或版本不符 " + row["instance"])
    return sources, instances

def add_stock(folder, sources, instances, anchors, dims):
    if not instances:
        return
    ctx = bpy.context
    cache = {}
    active, selection = ctx.view_layer.objects.active, list(ctx.selected_objects)
    try:
        for key, path in sources.items():
            # Each version has one centred, static mesh with multiple materials.
            before = set(bpy.data.objects)
            done = bpy.ops.import_scene.gltf(filepath=str(path), merge_vertices=False)
            added = set(bpy.data.objects) - before
            try:
                if 'FINISHED' not in done or len(added)!=1 or next(iter(added)).type != 'MESH':
                    raise ValueError("器件文件格式无效 " + key)
                mesh = next(iter(added)).data
                mesh.name = "PS." + key
                cache[key] = mesh
            finally:
                for item in added:
                    bpy.data.objects.remove(item, do_unlink=True)
        for row in instances:
            obj = bpy.data.objects.new(row["instance"], cache[row["key"]])
            folder.objects.link(obj)
            a = anchors[row["owner"]]
            obj.parent = a
            tx = Matrix.Translation(position(dims, row)) @ Matrix.Rotation(math.radians(row["angle"]), 4, 'Y')
            if row["side"] == "back":
                tx = tx @ Matrix.Rotation(math.pi, 4, 'X')
            obj.matrix_basis = a.matrix_world.inverted() @ tx
            obj["ps_instance"] = row["instance"]
            obj["ps_version"] = row["key"]
        ctx.view_layer.update()
    finally:
        for o in selection:
            o.select_set(True)
        ctx.view_layer.objects.active = active

def import_order(path):
    file = Path(path)
    if not file.is_file() or file.stat().st_size > 48*1024*1024:
        raise ValueError("请选择小于 48 MB 的工单 JSON")
    j = json.loads(file.read_text(encoding="utf-8-sig"))
    if j.get("format") != "partscope.work/1" or j.get("unit") != "mm":
        raise ValueError("工单格式或单位不符")
    if not (0 < len(j["parts"]) <= 20000 and len(j["zones"]) <= 1000):
        raise ValueError("清单为空或过大")
    d = j["identity"]
    ids = set()
    for p in j["parts"]+j["zones"]:
        if p["id"] in ids:
            raise ValueError("编号重复")
        ids.add(p["id"])
        if not all(isinstance(p[k], (float,int)) and math.isfinite(p[k]) and abs(p[k]) < 10000 for k in ("x","y","z","d")):
            raise ValueError("坐标无效")
        if not ((p.get("r") or 0) > 0 or p.get("w",0) > 0 and p.get("h",0) > 0):
            raise ValueError("尺寸无效")
    library, placements = stock_files(file.parent, j)
    scene = bpy.context.scene
    root = new_collection("PS " + j["project"] + " · r" + str(j["revision"]), scene.collection)
    root["partscopeWork"] = j["hash"]
    root["partscopeOrder"] = j["project"]
    root["partscopeRevision"] = j["revision"]
    root["partscopeSandbox"] = j.get("sandbox", False)
    root["partscopeDraft"] = j.get("draft", True)
    anchors = new_collection("01 · 部件锚点", root)
    guides = new_collection("02 · 尺寸参考", root)
    keepout = new_collection("03 · 禁放区", root)
    scene["ps_active_collection"] = root.name
    for p in j["parts"]:
        a = bpy.data.objects.new(p["id"], None)
        anchors.objects.link(a)
        a.location = position(d, p)
        a.rotation_euler.y = math.radians(p.get("angle", 0))
        a.empty_display_type = 'ARROWS'
        a.empty_display_size = min(2.0, max(.35, p["w"]*.18)) * MM
        a.show_name = len(j["parts"]) <= 80
        a["partscopeId"] = p["id"]
        a["ps_role"] = p["kind"]
        a["ps_material"] = p["material"]
        a["ps_label"] = p["name"]
        a["ps_size_mm"] = [float(p[k]) for k in ("w","h","d")]
        a["ps_parent"] = p.get("parent", "")
        a["ps_proof"] = p.get("proof", "")
        a["ps_mount"] = p.get("side", "front")
        a["ps_seed"] = p.get("repeat",{}).get("seed","")
        a["ps_marking"] = p.get("marking","")
        a["ps_ref"] = p.get("ref","")
        a["ps_pad_count"] = len(p.get("pads",[]))
        wireframe(guides,p,d,"SIZE")
    for p in j["zones"]:
        wireframe(keepout,p,d,"ZONE")
    make_pad_guides(root, j["parts"], d)
    bpy.context.view_layer.update()
    if placements:
        a = {obj["partscopeId"]:obj for obj in anchors.objects}
        add_stock(new_collection("04 · 公共器件", root), library, placements, a, d)
        root["ps_stock_count"] = len(placements)
    return root

def active_order(ctx):
    name = ctx.scene.get("ps_active_collection", "")
    root = bpy.data.collections.get(name)
    if not root or not root.get("partscopeWork"):
        raise ValueError("请先导入工单")
    return root

def anchor_of(ctx):
    root = active_order(ctx)
    a = ctx.view_layer.objects.active
    if not a or not a.get("partscopeId") or a.name not in root.all_objects:
        raise ValueError("最后选中工单中的一个锚点")
    return a

def attach_selection(ctx):
    a = anchor_of(ctx)
    pieces = [o for o in ctx.selected_objects if o.type == 'MESH' and not o.get("partscopeGuide") and not o.get("partscopeId")]
    if not pieces:
        raise ValueError("请先选实体，再把锚点设为活动对象")
    for o in pieces:
        world = o.matrix_world.copy()
        o.parent = a
        o.matrix_parent_inverse = a.matrix_world.inverted()
        o.matrix_world = world
    return len(pieces)

def material(name, color, metal, rough):
    name = "PS04 " + name
    if bpy.data.materials.get(name):
        return bpy.data.materials[name]
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    shader = next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = rough
    return m

def make_passive(ctx):
    """Explicitly chosen rectangular MLCC. Sizes come from the selected BOM row."""
    a = anchor_of(ctx)
    if a.get('ps_role') != 'passive' or a.get('ps_material') != 'ceramic' or a.children:
        raise ValueError("请选尚无模型的陶瓷阻容位号，核对端头比例后使用")
    w,h,d = (float(v) * MM for v in a["ps_size_mm"])
    e = min(w * .21, h * .34, d * .45)
    ceramic = material("ceramic",(.44,.245,.124),.04,.54)
    tin = material("tin",(.59,.6,.61),.88,.31)
    for i in (-1,0,1):
        sx, sy, sz = (e,d,h) if i else (w-1.96*e,.96*d,.96*h)
        from bmesh import new, ops
        mesh = bpy.data.meshes.new("MLCC")
        bm = new()
        ops.create_cube(bm, size=1)
        bm.transform(Matrix.Diagonal((sx,sy,sz,1)))
        bm.to_mesh(mesh)
        bm.free()
        o = bpy.data.objects.new(a["partscopeId"] + ("_end" if i else "_body"),mesh)
        a.users_collection[0].objects.link(o)
        o.parent = a
        o.location = (i*(w-e)/2,0,0)
        o.data.materials.append(tin if i else ceramic)
        bevel = o.modifiers.new("Edge", 'BEVEL')
        bevel.width = min(e * .12, min(sx,sy,sz) * .18)
        bevel.use_clamp_overlap = True
        bevel.segments = 3
        bevel.harden_normals = True
        for face in o.data.polygons:
            face.use_smooth = True
        o.modifiers.new("Face normals", 'WEIGHTED_NORMAL')
    ctx.view_layer.update()

def propagate_seed(ctx):
    """Link approved seed meshes at their explicitly reconciled anchors."""
    root = active_order(ctx)
    seed = anchor_of(ctx)
    targets = [a for a in root.all_objects if a.get("ps_seed") == seed["partscopeId"] and not a.children]
    if root["partscopeDraft"]:
        raise ValueError("请先解决工单中的装配或证据问题，再复用样件")
    if not targets:
        raise ValueError("没有尚待建模且已核实为该样件的位号")
    children = list(seed.children)
    if not children or any(o.type != 'MESH' or o.children or o.animation_data or o.constraints or o.get("partscopeGuide") or o.get("partscopeProxy") for o in children):
        raise ValueError("请先制作独立、静态的样件网格，直接挂到当前锚点")
    for a in targets:
        if any(a.get(k) != seed.get(k) for k in ("ps_role","ps_material","ps_mount","ps_pad_count")) or tuple(a["ps_size_mm"]) != tuple(seed["ps_size_mm"]):
            raise ValueError("尺寸、面别、材料或焊盘数不同，请单独建模")
    # Cache matrices before changing the scene. No unverified anchor is touched.
    ctx.view_layer.update()
    local = [(o,seed.matrix_world.inverted() @ o.matrix_world) for o in children]
    created = []
    try:
        for a in targets:
            for i,(o,matrix) in enumerate(local):
                clone = o.copy()
                created.append(clone)
                clone.name = a["partscopeId"] + "_mesh_" + str(i)
                a.users_collection[0].objects.link(clone)
                clone.parent = a
                clone.matrix_parent_inverse = Matrix.Identity(4)
                clone.matrix_basis = matrix
        ctx.view_layer.update()
    except Exception:
        for o in created:
            bpy.data.objects.remove(o,do_unlink=True)
        raise
    return len(targets)

def export_order(ctx, filename, draft=False):
    root = active_order(ctx)
    anchors = [o for o in root.all_objects if o.get("partscopeId")]
    if not anchors:
        raise ValueError("未找到部件锚点")
    missing, targets = [], []
    for a in anchors:
        children = [o for o in a.children_recursive if not o.get("partscopeGuide")]
        if not any(o.type == 'MESH' for o in children):
            missing.append(a.get("partscopeId"))
            if draft:
                continue
        if any(o.get('partscopeProxy') or o.get('partscopeId') for o in children):
            raise ValueError("请移除占位几何或嵌套锚点")
        targets.extend([a]+children)
    if missing and not draft:
        raise ValueError("尚缺实体 " + ", ".join(missing[:12]))
    if not targets:
        raise ValueError("没有可预览的实体")
    if any(o.name not in ctx.view_layer.objects or o.hide_get() or o.hide_select for o in targets):
        raise ValueError("请取消隐藏或选择限制后再检出实体")
    previous = list(ctx.selected_objects)
    active = ctx.view_layer.objects.active
    try:
        bpy.ops.object.select_all(action='DESELECT')
        for o in targets:
            o.select_set(True)
        ctx.view_layer.objects.active = targets[0]
        result = bpy.ops.export_scene.gltf(filepath=str(filename),export_format='GLB',
             use_selection=True,export_extras=True,export_yup=True,export_apply=True,
             export_normals=True,export_animations=False,export_materials='EXPORT')
        if 'FINISHED' not in result:
            raise ValueError("glTF 导出未完成")
    finally:
        bpy.ops.object.select_all(action='DESELECT')
        for o in previous:
            o.select_set(True)
        ctx.view_layer.objects.active = active

def action(op, fn, *args):
    try:
        fn(*args)
        return {'FINISHED'}
    except Exception as exc:
        op.report({'ERROR'}, str(exc)[:300])
        return {'CANCELLED'}

class PS_OT_open(bpy.types.Operator,ImportHelper):
    bl_idname = 'psstudio.open_order'
    bl_label = "导入工单"
    bl_options = {'REGISTER','UNDO'}
    filename_ext = ".json"
    filter_glob: StringProperty(default="*.json", options={'HIDDEN'})
    def execute(self, context):
        return action(self, import_order, self.filepath)

class PS_OT_attach(bpy.types.Operator):
    bl_idname = 'psstudio.bind_assembly'
    bl_label = "将所选实体挂至活动锚点"
    bl_options = {'REGISTER','UNDO'}
    def execute(self, context):
        return action(self, attach_selection, context)

class PS_OT_passive(bpy.types.Operator):
    bl_idname = 'psstudio.make_passive'
    bl_label = "按清单生成选定 MLCC"
    bl_options = {'REGISTER','UNDO'}
    def execute(self, context):
        return action(self, make_passive, context)

class PS_OT_repeat(bpy.types.Operator):
    bl_idname = 'psstudio.repeat_approved'
    bl_label = "复用到已核对的同封装位号"
    bl_options = {'REGISTER','UNDO'}
    def execute(self, context):
        try:
            count = propagate_seed(context)
            self.report({'INFO'}, "已放置 " + str(count) + " 个零件，保留已有实体")
            return {'FINISHED'}
        except Exception as exc:
            self.report({'ERROR'},str(exc)[:300])
            return {'CANCELLED'}

def send_preview(ctx, port=5193):
    """Explicit interactive command. Only send to the project on this computer."""
    import http.client
    import struct
    import tempfile
    root = active_order(ctx)
    key = root["partscopeOrder"]
    if not re.fullmatch("[a-zA-Z0-9_-]+", key):
        raise ValueError("项目 ID 无效")
    local = "http://127.0.0.1:" + str(int(port))
    def request(url, body=None, token=None):
        conn = http.client.HTTPConnection("127.0.0.1", int(port), timeout=50)
        headers = {"Origin":local}
        if token:
            headers.update({"X-PS-Key":token, "Content-Type":"application/octet-stream"})
        try:
            conn.request("POST" if body else "GET", "/api/"+url, body, headers)
            res = conn.getresponse()
            result = json.loads(res.read())
            if res.status!=200:
                raise ValueError(result.get("error", "连接错误"))
            return result
        finally:
            conn.close()
    bootstrap = request("bootstrap")
    if not any(p["id"]==key for p in bootstrap["projects"]):
        raise ValueError("请先打开生成此工单的本机工坊")
    if request("projects/"+key)["rev"] != root["partscopeRevision"]:
        raise ValueError("工单已更新，请核对最新修订后重导工单")
    with tempfile.TemporaryDirectory() as temp:
        model = Path(temp)/"preview.glb"
        export_order(ctx, model, draft=True)
        info = json.dumps({"label":"Blender · "+str(root["partscopeRevision"])+" 版草稿"}).encode()
        data = struct.pack("<I",len(info)) + info + model.read_bytes()
        return request("live/"+key+"/draft", data, bootstrap["token"])

class PS_OT_preview(bpy.types.Operator):
    bl_idname = 'psstudio.preview_order'
    bl_label = "发送到本机实时预览"
    def execute(self, context):
        return action(self, send_preview, context)

class PS_OT_export(bpy.types.Operator,ExportHelper):
    bl_idname = 'psstudio.export_order'
    bl_label = "导出候选 GLB"
    filename_ext = ".glb"
    filter_glob: StringProperty(default="*.glb", options={'HIDDEN'})
    def execute(self, context):
        return action(self, export_order, context, self.filepath)

class PS_PT_tools(bpy.types.Panel):
    bl_label = "PartScope 工单"
    bl_idname = "VIEW3D_PT_partscope"
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    bl_category = "PartScope"
    def draw(self, context):
        layout = self.layout
        layout.operator(PS_OT_open.bl_idname,icon='IMPORT')
        current = context.scene.get("ps_active_collection")
        if current:
            layout.label(text=current)
            root = bpy.data.collections.get(current)
            pads = bpy.data.collections.get(root.get("ps_pad_group","")) if root else None
            if pads:
                layout.prop(pads,"hide_viewport",text="显示焊盘外框",invert_checkbox=True)
            layout.operator(PS_OT_attach.bl_idname)
            layout.operator(PS_OT_passive.bl_idname)
            layout.operator(PS_OT_repeat.bl_idname)
            layout.operator(PS_OT_preview.bl_idname,icon='HIDE_OFF')
            layout.operator(PS_OT_export.bl_idname,icon='EXPORT')
            ob = context.view_layer.objects.active
            if ob and ob.get("partscopeId"):
                layout.label(text=ob.get("ps_label",""))
                layout.label(text=" × ".join("%.2f" % x for x in ob["ps_size_mm"]) + " mm")
                layout.label(text=ob.get("ps_mount","") + " / " + ob.get("ps_material",""))

classes=(PS_OT_open,PS_OT_attach,PS_OT_passive,PS_OT_repeat,PS_OT_preview,PS_OT_export,PS_PT_tools)
def register():
    for c in classes:
        bpy.utils.register_class(c)

def unregister():
    for c in reversed(classes):
        bpy.utils.unregister_class(c)

if __name__=='__main__':
    register()
