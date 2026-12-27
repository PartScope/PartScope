# Real Blender / bpy test. Import unmodified work-order archive contents.
from pathlib import Path
import sys, bpy
work=Path(sys.argv[-1]).resolve()
sys.path.insert(0,str(work))
import partscope as ps
ps.register()
scene=ps.import_order(work / 'work-order.json')
placements=[o for o in scene.all_objects if o.get('ps_instance')]
assert len(placements)==scene['ps_stock_count']>0
print('Instances',len(placements),'meshes',len(set(o.data.name for o in placements)))
ps.export_order(bpy.context, work / 'draft.glb', draft=True)
if '--send' in sys.argv:
    print('Stream',ps.send_preview(bpy.context,int(sys.argv[sys.argv.index('--send')+1])))
ps.unregister()
