# Blender materials with code (use with blender_run_code)

Rules: `bpy` is already imported. Make one material per look and reuse it. Colors are (red, green, blue) from 0 to 1.

## Make and apply a material
```python
def set_input(bsdf, names, value):
    for n in names:  # input names differ between Blender versions
        if n in bsdf.inputs:
            bsdf.inputs[n].default_value = value
            return

def make_material(name, color, metallic=0.0, roughness=0.5):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    set_input(bsdf, ["Base Color"], (*color, 1))
    set_input(bsdf, ["Metallic"], metallic)
    set_input(bsdf, ["Roughness"], roughness)
    return mat

obj = bpy.data.objects["Cube"]
mat = make_material("BrushedMetal", (0.8, 0.8, 0.82), metallic=1.0, roughness=0.35)
obj.data.materials.clear()
obj.data.materials.append(mat)
print("Applied", mat.name, "to", obj.name)
```

## Starting values for common looks
| Look | Color | Metallic | Roughness |
|---|---|---|---|
| Brushed metal | (0.8, 0.8, 0.82) | 1.0 | 0.35 |
| Chrome | (0.9, 0.9, 0.9) | 1.0 | 0.05 |
| Gold | (1.0, 0.77, 0.34) | 1.0 | 0.25 |
| Plastic | any bright color | 0.0 | 0.4 |
| Rubber | (0.03, 0.03, 0.03) | 0.0 | 0.9 |
| Wood | (0.35, 0.2, 0.1) | 0.0 | 0.6 |
| Ceramic | (0.95, 0.95, 0.93) | 0.0 | 0.15 |

## Glass
```python
mat = bpy.data.materials.new("Glass")
mat.use_nodes = True
bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
for n in ("Transmission Weight", "Transmission"):
    if n in bsdf.inputs:
        bsdf.inputs[n].default_value = 1.0
        break
bsdf.inputs["Roughness"].default_value = 0.0
bsdf.inputs["IOR"].default_value = 1.45
obj = bpy.data.objects["Cube"]
obj.data.materials.clear()
obj.data.materials.append(mat)
print("Glass applied to", obj.name)
```

## Glowing (lamp, screen)
```python
mat = bpy.data.materials.new("Glow")
mat.use_nodes = True
bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
for n in ("Emission Color", "Emission"):
    if n in bsdf.inputs:
        bsdf.inputs[n].default_value = (1.0, 0.8, 0.5, 1)
        break
bsdf.inputs["Emission Strength"].default_value = 5.0
obj = bpy.data.objects["Cube"]
obj.data.materials.clear()
obj.data.materials.append(mat)
print("Glow applied to", obj.name)
```

In blender_design, set "material" on each part (wood, leather, rubber, fabric, concrete, metal, car_paint, plastic, glass) instead of running code.
