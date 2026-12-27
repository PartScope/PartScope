# Use an empty bpy process, not a running artist's session.
import bpy,sys,json
from pathlib import Path
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'blender'))
import partscope as ps
from mathutils import Vector
work=Path(sys.argv[-1])
ps.register()
sample=json.loads((work/'work-order.json').read_text(encoding='utf8'))
initial=len(bpy.context.scene.objects)
project=ps.import_order(str(work/'work-order.json'))
ctx=bpy.context
assert len(ctx.scene.objects)>initial
anchors={a['partscopeId']:a for a in project.all_objects if a.get('partscopeId')}
assert len(anchors)==len(sample['parts'])
pads=[a for a in project.all_objects if a.get('partscopeGuide') and a.get('ps_pad_count')]
assert len(pads)==1 and pads[0].get('ps_pad_count')==128
assert len(pads[0].data.vertices)==128*4
assert len([a for a in project.all_objects if a.get('partscopeGuide')])==len(sample['parts'])+len(sample['zones'])+1
try:
    ps.export_order(ctx, work/'bad.glb')
    raise AssertionError('missing parts exported')
except ValueError as exc:
    assert '尚缺实体' in str(exc)
for p in sample['parts']:
    a=anchors[p["id"]]
    if p.get('repeat'):
        continue
    if p['kind']=='passive':
        ctx.view_layer.objects.active=a
        ps.make_passive(ctx)
        assert len(a.children)==3
    else:
        # Procedural test geometry represents no product. Compare envelopes only.
        bpy.ops.mesh.primitive_cube_add(size=1,location=a.location)
        cube=ctx.active_object
        cube.name="metrology_"+p["id"]
        cube.scale=Vector((p['w'],p['d'],p['h']))*.001
        cube.data.materials.append(ps.material("cal-test",(.32,.42,.46),.27,.35))
        ctx.view_layer.update()
        a.select_set(True)
        ctx.view_layer.objects.active=a
        ps.attach_selection(ctx)
        assert cube.parent==a
repeat = [p for p in sample["parts"] if p.get("repeat")]
if repeat:
    src=anchors['C1']
    ctx.view_layer.objects.active=src
    count=ps.propagate_seed(ctx)
    assert count==len(repeat)==11
    for p in repeat:
        a=anchors[p["id"]]
        assert len(a.children)==3
        assert {o.data for o in a.children}=={o.data for o in src.children}
        assert (a.matrix_world.translation-ps.position(sample['identity'],p)).length < 1e-6
    try:
        ps.propagate_seed(ctx)
        raise AssertionError('repeat should skip existing meshes')
    except ValueError:
        pass
ps.export_order(ctx, work/'out.glb')
print("OK",bpy.app.version_string,len(anchors),'parts')
ps.unregister()
