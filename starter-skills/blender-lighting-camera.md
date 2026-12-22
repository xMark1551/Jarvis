# Blender lights, camera and render settings with code (use with blender_run_code)

Rules: `bpy` is already imported. Light the scene before rendering, then use the blender_render tool. Area lights give soft, flattering light.

## Three-point lighting
```python
def add_light(name, kind, loc, energy, size=3):
    data = bpy.data.lights.new(name, kind)  # kind: AREA, POINT, SUN or SPOT
    data.energy = energy
    if kind == "AREA":
        data.size = size
    obj = bpy.data.objects.new(name, data)
    obj.location = loc
    bpy.context.collection.objects.link(obj)
    return obj

def aim(obj, target):
    c = obj.constraints.new("TRACK_TO")
    c.target = target
    c.track_axis = "TRACK_NEGATIVE_Z"
    c.up_axis = "UP_Y"

focus = bpy.data.objects.new("Focus", None)  # an empty marker the lights look at
focus.location = (0, 0, 1)
bpy.context.collection.objects.link(focus)
for name, loc, energy, size in [("Key", (4, -4, 5), 800, 3), ("Fill", (-5, -2, 3), 250, 4), ("Rim", (0, 5, 4), 500, 2)]:
    aim(add_light(name, "AREA", loc, energy, size), focus)
print("Added key, fill and rim lights")
```
Raise or lower energy if the render is too dark or washed out.

## Camera
```python
focus = bpy.data.objects.get("Focus")
if focus is None:
    focus = bpy.data.objects.new("Focus", None)
    focus.location = (0, 0, 1)
    bpy.context.collection.objects.link(focus)
cam_data = bpy.data.cameras.new("Cam")
cam_data.lens = 50  # smaller is wider, larger is more zoomed in
cam = bpy.data.objects.new("Cam", cam_data)
cam.location = (7, -7, 5)
bpy.context.collection.objects.link(cam)
c = cam.constraints.new("TRACK_TO")
c.target = focus
c.track_axis = "TRACK_NEGATIVE_Z"
c.up_axis = "UP_Y"
bpy.context.scene.camera = cam
print("Camera set")
```

## Background color
```python
scene = bpy.context.scene
if scene.world is None:
    scene.world = bpy.data.worlds.new("World")
world = scene.world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs["Color"].default_value = (0.05, 0.05, 0.07, 1)
print("Background set")
```

## Render size and quality
```python
scene = bpy.context.scene
scene.render.resolution_x = 1920
scene.render.resolution_y = 1080
for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):  # the name depends on the Blender version
    try:
        scene.render.engine = engine
        break
    except TypeError:
        pass
print("Render engine:", scene.render.engine)
```
