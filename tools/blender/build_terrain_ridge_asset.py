from __future__ import annotations

import math
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
BLEND_PATH = ROOT / "art/source/terrain/terrain_ridge.blend"
GLB_PATH = ROOT / "src/client/assets/terrain/terrain_ridge.glb"
PREVIEW_PATH = ROOT / "art/reviews/terrain/terrain_ridge.png"

PREFIX = "DA_TERRAIN_ridge"
ASSET_ID = "terrain_ridge"


def reset_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.context.scene.unit_settings.scale_length = 1


def make_mat(
    name: str,
    color: tuple[float, float, float, float],
    emission: tuple[float, float, float, float] | None = None,
    strength: float = 0.0,
):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = color
    mat.use_nodes = True
    bsdf = next((node for node in mat.node_tree.nodes if node.type == "BSDF_PRINCIPLED"), None)
    if bsdf:
        if "Base Color" in bsdf.inputs:
            bsdf.inputs["Base Color"].default_value = color
        if "Roughness" in bsdf.inputs:
            bsdf.inputs["Roughness"].default_value = 0.86
        if "Metallic" in bsdf.inputs:
            bsdf.inputs["Metallic"].default_value = 0.06
        if emission:
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = emission
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def link_to_root(obj: bpy.types.Object, root: bpy.types.Object) -> bpy.types.Object:
    obj.parent = root
    obj["assetId"] = ASSET_ID
    obj["blenderObjectPrefix"] = PREFIX
    return obj


def add_cube(
    name: str,
    location: tuple[float, float, float],
    scale: tuple[float, float, float],
    mat,
    root: bpy.types.Object,
    rotation: tuple[float, float, float] = (0, 0, 0),
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1, location=location, rotation=rotation)
    obj = bpy.context.object
    obj.name = f"{PREFIX}_{name}"
    obj.dimensions = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.rotation_euler = rotation
    if mat is not None:
        obj.data.materials.append(mat)
    return link_to_root(obj, root)


def add_prism(
    name: str,
    location: tuple[float, float, float],
    radius: float,
    depth: float,
    vertices: int,
    mat,
    root: bpy.types.Object,
    rotation: tuple[float, float, float] = (0, 0, 0),
    scale_top: float = 0.72,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location, rotation=rotation)
    obj = bpy.context.object
    obj.name = f"{PREFIX}_{name}"
    zmax = max(vertex.co.z for vertex in obj.data.vertices)
    for vertex in obj.data.vertices:
      if abs(vertex.co.z - zmax) < 0.001:
          vertex.co.x *= scale_top
          vertex.co.y *= scale_top
    obj.data.update()
    if mat is not None:
        obj.data.materials.append(mat)
    return link_to_root(obj, root)


def create_asset() -> None:
    reset_scene()

    mats = {
        "base": make_mat("DA_mat_ridge_dark_saltstone_base", (0.10, 0.14, 0.14, 1)),
        "face": make_mat("DA_mat_ridge_slate_fracture_faces", (0.18, 0.25, 0.24, 1)),
        "cap": make_mat("DA_mat_ridge_pale_saltglass_caps", (0.40, 0.54, 0.50, 1)),
        "glow": make_mat("DA_mat_ridge_low_cyan_fault_lines", (0.22, 0.78, 0.72, 1), (0.12, 0.62, 0.58, 1), 0.55),
    }

    root = bpy.data.objects.new(f"{PREFIX}_ROOT", None)
    bpy.context.collection.objects.link(root)
    root["assetId"] = ASSET_ID
    root["originalityGuardrails"] = "Original low-poly terrain ridge; no copied RTS cliff tiles, no photogrammetry rock, no real terrain asset pack and no gameplay collision data."
    root["meshBudget"] = "target 9 / max 14 major parts"

    add_cube("long_low_shadow_footprint", (0, 0, 0.08), (3.9, 0.74, 0.12), mats["base"], root, rotation=(0, 0, math.radians(-4)))
    add_prism("left_fractured_pillar", (-1.28, -0.02, 0.55), 0.46, 0.92, 5, mats["face"], root, rotation=(0, 0, math.radians(12)), scale_top=0.62)
    add_prism("center_tall_fractured_pillar", (-0.18, 0.03, 0.76), 0.58, 1.34, 6, mats["face"], root, rotation=(0, 0, math.radians(-10)), scale_top=0.52)
    add_prism("right_fractured_pillar", (1.05, -0.04, 0.48), 0.42, 0.78, 5, mats["face"], root, rotation=(0, 0, math.radians(22)), scale_top=0.68)

    add_cube("left_pale_cap", (-1.22, -0.08, 1.05), (0.62, 0.20, 0.10), mats["cap"], root, rotation=(0, 0, math.radians(18)))
    add_cube("center_pale_cap", (-0.08, 0.02, 1.47), (0.84, 0.22, 0.11), mats["cap"], root, rotation=(0, 0, math.radians(-14)))
    add_cube("right_pale_cap", (1.12, -0.06, 0.90), (0.52, 0.18, 0.10), mats["cap"], root, rotation=(0, 0, math.radians(28)))

    add_cube("cyan_fault_line_front", (-0.30, -0.43, 0.34), (2.90, 0.055, 0.055), mats["glow"], root, rotation=(0, 0, math.radians(-7)))
    add_cube("cyan_fault_line_back", (0.42, 0.39, 0.36), (2.15, 0.05, 0.05), mats["glow"], root, rotation=(0, 0, math.radians(10)))
    add_cube("small_broken_salt_slab", (1.78, 0.14, 0.28), (0.44, 0.26, 0.18), mats["cap"], root, rotation=(0, 0, math.radians(-22)))

    bpy.ops.object.light_add(type="AREA", location=(-3.8, -5.8, 5.0))
    light = bpy.context.object
    light.name = f"{PREFIX}_preview_key_light"
    light.data.energy = 430
    light.data.size = 4.8

    bpy.ops.object.camera_add(location=(5.2, -6.8, 4.2), rotation=(math.radians(58), 0, math.radians(37)))
    camera = bpy.context.object
    bpy.context.scene.camera = camera
    camera.name = f"{PREFIX}_preview_camera"
    camera.data.lens = 38

    bpy.context.scene.render.engine = "BLENDER_EEVEE"
    bpy.context.scene.render.resolution_x = 1400
    bpy.context.scene.render.resolution_y = 1000
    bpy.context.scene.eevee.taa_render_samples = 32

    BLEND_PATH.parent.mkdir(parents=True, exist_ok=True)
    GLB_PATH.parent.mkdir(parents=True, exist_ok=True)
    PREVIEW_PATH.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))

    bpy.ops.object.select_all(action="DESELECT")
    for child in root.children:
        child.select_set(True)
    root.select_set(True)
    bpy.context.view_layer.objects.active = root

    bpy.ops.export_scene.gltf(
        filepath=str(GLB_PATH),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
    )

    bpy.context.scene.render.filepath = str(PREVIEW_PATH)
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    create_asset()
