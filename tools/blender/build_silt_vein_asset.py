from __future__ import annotations

import math
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
BLEND_PATH = ROOT / "art/source/terrain/terrain_silt_vein.blend"
GLB_PATH = ROOT / "src/client/assets/terrain/terrain_silt_vein.glb"
PREVIEW_PATH = ROOT / "art/reviews/terrain/terrain_silt_vein.png"

PREFIX = "DA_TERRAIN_silt_vein"
ASSET_ID = "terrain_silt_vein"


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
            bsdf.inputs["Roughness"].default_value = 0.68
        if "Metallic" in bsdf.inputs:
            bsdf.inputs["Metallic"].default_value = 0.04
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


def add_cylinder(
    name: str,
    location: tuple[float, float, float],
    radius: float,
    depth: float,
    vertices: int,
    mat,
    root: bpy.types.Object,
    rotation: tuple[float, float, float] = (0, 0, 0),
    scale_top: float = 1.0,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location, rotation=rotation)
    obj = bpy.context.object
    obj.name = f"{PREFIX}_{name}"
    if scale_top != 1:
        zmax = max(vertex.co.z for vertex in obj.data.vertices)
        for vertex in obj.data.vertices:
            if abs(vertex.co.z - zmax) < 0.001:
                vertex.co.x *= scale_top
                vertex.co.y *= scale_top
        obj.data.update()
    if mat is not None:
        obj.data.materials.append(mat)
    return link_to_root(obj, root)


def add_crystal(
    name: str,
    location: tuple[float, float, float],
    radius: float,
    depth: float,
    yaw: float,
    tilt: float,
    mat,
    root: bpy.types.Object,
) -> bpy.types.Object:
    crystal = add_cylinder(
        name,
        location,
        radius,
        depth,
        5,
        mat,
        root,
        rotation=(math.radians(tilt), 0, math.radians(yaw)),
        scale_top=0.34,
    )
    crystal["readCue"] = "low cyan silt crystal shard"
    return crystal


def create_asset() -> None:
    reset_scene()

    mats = {
        "base": make_mat("DA_mat_silt_vein_saltglass_base", (0.18, 0.27, 0.25, 1)),
        "ridge": make_mat("DA_mat_silt_vein_dark_ridge", (0.08, 0.12, 0.12, 1)),
        "crystal": make_mat("DA_mat_silt_vein_pale_cyan_shards", (0.50, 0.88, 0.82, 1), (0.22, 0.88, 0.78, 1), 0.55),
        "glow": make_mat("DA_mat_silt_vein_resource_glow", (0.28, 0.96, 0.88, 1), (0.18, 0.88, 0.78, 1), 1.2),
    }

    root = bpy.data.objects.new(f"{PREFIX}_ROOT", None)
    bpy.context.collection.objects.link(root)
    root["assetId"] = ASSET_ID
    root["originalityGuardrails"] = "Original silt resource node; no copied ore field, gem field or recognizable Tiberium/crystal layout; no real-world mining brand marks."
    root["meshBudget"] = "target 12 / max 18 major parts"

    base = add_cylinder("irregular_hex_saltglass_base", (0, 0, 0.12), 1.72, 0.24, 7, mats["base"], root, scale_top=0.86)
    base.scale.x = 1.22
    base.scale.y = 0.82
    base["readCue"] = "flat build-map resource footprint"
    add_cube("dark_fault_ridge_north", (-0.42, -0.12, 0.30), (1.18, 0.18, 0.16), mats["ridge"], root, rotation=(0, 0, math.radians(-18)))
    add_cube("dark_fault_ridge_south", (0.42, 0.28, 0.31), (1.04, 0.16, 0.14), mats["ridge"], root, rotation=(0, 0, math.radians(22)))

    crystals = [
        ("central_tall_shard", (0.00, -0.04, 0.70), 0.26, 1.18, 8, -5),
        ("left_forward_shard", (-0.58, -0.42, 0.53), 0.18, 0.78, -24, 10),
        ("right_forward_shard", (0.56, -0.36, 0.50), 0.16, 0.70, 31, -9),
        ("rear_low_shard", (-0.18, 0.52, 0.43), 0.15, 0.58, 54, 8),
        ("right_rear_shard", (0.68, 0.34, 0.46), 0.14, 0.62, -42, -6),
    ]
    for name, location, radius, depth, yaw, tilt in crystals:
        add_crystal(name, location, radius, depth, yaw, tilt, mats["crystal"], root)

    add_cube("cyan_crack_spine", (0.0, 0.02, 0.36), (1.72, 0.07, 0.06), mats["glow"], root, rotation=(0, 0, math.radians(18)))
    add_cube("cyan_side_crack_left", (-0.58, 0.20, 0.35), (0.76, 0.055, 0.05), mats["glow"], root, rotation=(0, 0, math.radians(-38)))
    add_cube("cyan_side_crack_right", (0.62, -0.26, 0.35), (0.68, 0.055, 0.05), mats["glow"], root, rotation=(0, 0, math.radians(-28)))

    bpy.ops.object.light_add(type="AREA", location=(-3.6, -5.8, 5.0))
    light = bpy.context.object
    light.name = f"{PREFIX}_preview_key_light"
    light.data.energy = 420
    light.data.size = 4.8

    bpy.ops.object.camera_add(location=(5.0, -6.8, 4.5), rotation=(math.radians(58), 0, math.radians(36)))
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
