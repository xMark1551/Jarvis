# Blender modeling with code (use with blender_run_code)

Rules: `bpy` is already imported. Find objects by name with `bpy.data.objects["Name"]`. Keep code short and print one line about what you did. Prefer modifiers (they stay editable) over applying them. If the code fails, read the error, fix one thing and try once more.

## Soft edges (bevel)
```python
obj = bpy.data.objects["Cube"]
m = obj.modifiers.new("Bevel", "BEVEL")
m.width = 0.05  # about 2 to 5 percent of the object's size
m.segments = 3
print("Bevelled", obj.name)
```

## Smooth shading
```python
obj = bpy.data.objects["Cube"]
for p in obj.data.polygons:
    p.use_smooth = True
print("Smoothed", obj.name)
```

## Rounder, softer shapes (subdivision)
```python
obj = bpy.data.objects["Cube"]
m = obj.modifiers.new("Subsurf", "SUBSURF")
m.levels = 2
m.render_levels = 2
print("Subdivided", obj.name)
```

## Mirror (build half, get both sides)
```python
obj = bpy.data.objects["Cube"]
m = obj.modifiers.new("Mirror", "MIRROR")
m.use_axis[0] = True  # mirror across x; use_axis[1] is y, [2] is z
print("Mirrored", obj.name)
```

## Repeat (array), for fence posts, stairs, legs, windows
```python
obj = bpy.data.objects["Cube"]
m = obj.modifiers.new("Array", "ARRAY")
m.count = 4
m.use_relative_offset = True
m.relative_offset_displace = (1.2, 0, 0)  # gap in object widths
print("Repeated", obj.name)
```

## Cut a hole (boolean)
```python
obj = bpy.data.objects["Cube"]
cutter = bpy.data.objects["Cutter"]
m = obj.modifiers.new("Cut", "BOOLEAN")
m.operation = "DIFFERENCE"
m.object = cutter
cutter.display_type = "WIRE"
cutter.hide_render = True
print("Cut", obj.name, "with", cutter.name)
```

## Duplicate
```python
obj = bpy.data.objects["Cube"]
copy = obj.copy()
copy.data = obj.data.copy()
copy.name = obj.name + "_copy"
bpy.context.collection.objects.link(copy)
copy.location.x += 3
print("Duplicated to", copy.name)
```

## Group parts so they move together
```python
parent = bpy.data.objects["Cube"]
child = bpy.data.objects["Cutter"]
child.parent = parent
print(child.name, "now follows", parent.name)
```

## Tips for good designs
- Plan the parts first: list each part with its size and position, then build them one at a time.
- Real objects are rarely sharp: bevel almost everything.
- Build a base, then add details. Check with blender_list as you go.
