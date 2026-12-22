# Build a whole object with code (use with blender_run_code)

Use this when asked to make a thing ("make a chair", "make a table lamp"). `bpy` is already imported.

## Steps
1. List the parts with size and position in meters. The floor is z = 0.
2. Build every part in one run with the helpers below. Include the helpers each time.
3. Check the printed size, then render with blender_render. Light and camera: see blender-lighting-camera.md.
4. Fix only what looks wrong. Change the object by name instead of building it again.

## Helpers and example (a table)
```python
import bpy, bmesh
from mathutils import Vector

def group(name):
    root = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(root)
    return root

def material(name, color, roughness=0.5):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    return mat

def part(root, name, shape, size, loc, mat, bevel=0.01):
    bm = bmesh.new()
    if shape == "box":
        bmesh.ops.create_cube(bm, size=1)
    elif shape in ("cylinder", "cone"):
        bmesh.ops.create_cone(bm, cap_ends=True, segments=48, radius1=0.5,
                              radius2=0.5 if shape == "cylinder" else 0, depth=1)
    elif shape == "sphere":
        bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=0.5)
    else:
        raise ValueError("Unknown shape: " + shape)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)  # size is the full width, depth, height
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc  # loc is the center of the part
    obj.parent = root
    mesh.materials.append(mat)
    if bevel and shape != "sphere":
        m = obj.modifiers.new("Bevel", "BEVEL")
        m.width = bevel
        m.segments = 3
    bpy.context.collection.objects.link(obj)
    return obj

def report(root):
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in root.children for c in o.bound_box]
    low = [min(p[i] for p in pts) for i in range(3)]
    high = [max(p[i] for p in pts) for i in range(3)]
    print(root.name, "parts:", len(root.children),
          "size:", [round(h - l, 2) for l, h in zip(low, high)],
          "lowest z:", round(low[2], 2))

table = group("Table")
wood = material("Wood", (0.35, 0.2, 0.1), 0.6)
part(table, "Top", "box", (1.2, 0.7, 0.05), (0, 0, 0.725), wood)
for i, x in enumerate((-0.54, 0.54)):
    for j, y in enumerate((-0.29, 0.29)):
        part(table, f"Leg{i}{j}", "box", (0.06, 0.06, 0.7), (x, y, 0.35), wood)
report(table)
```

## Check before saying it is done
- "lowest z" is 0, so nothing floats or sinks.
- The size is believable: a table is about 0.75 high, a chair seat 0.45, a mug 0.1.
- Parts touch or overlap a little. No gaps.
- Use the names Blender printed. It adds .001 if a name is taken.
