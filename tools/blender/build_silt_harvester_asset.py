from __future__ import annotations

import math
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
BLEND_PATH = ROOT / "art/source/units/unit_silt_harvester.blend"
GLB_PATH = ROOT / "src/client/assets/units/unit_silt_harvester.glb"
PREVIEW_PATH = ROOT / "art/reviews/units/unit_silt_harvester.png"

PREFIX = "DA_UNIT_silt_harvester"
ASSET_ID = "unit_silt_harvester"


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
            bsdf.inputs["Roughness"].default_value = 0.76
        if "Metallic" in bsdf.inputs:
            bsdf.inputs["Metallic"].default_value = 0.14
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


def create_asset() -> None:
    reset_scene()

    mats = {
        "shadow": make_mat("DA_mat_harvester_dark_underframe", (0.045, 0.058, 0.064, 1)),
        "hull": make_mat("DA_mat_harvester_wide_utility_hull", (0.24, 0.42, 0.40, 1)),
        "hopper": make_mat("DA_mat_harvester_rear_silo_hopper", (0.36, 0.50, 0.46, 1)),
        "tread": make_mat("DA_mat_harvester_twin_treads", (0.075, 0.095, 0.095, 1)),
        "trim": make_mat("DA_mat_harvester_warm_service_trim", (0.74, 0.56, 0.24, 1), (0.08, 0.05, 0.01, 1), 0.08),
        "glow": make_mat("DA_mat_harvester_cyan_silt_scan", (0.25, 0.95, 0.86, 1), (0.20, 0.88, 0.80, 1), 1.05),
        "comb": make_mat("DA_mat_harvester_front_sifter_teeth", (0.80, 0.64, 0.30, 1), (0.10, 0.06, 0.01, 1), 0.08),
    }

    root = bpy.data.objects.new(f"{PREFIX}_ROOT", None)
    bpy.context.collection.objects.link(root)
    root["assetId"] = ASSET_ID
    root["originalityGuardrails"] = "Original economic harvester; no copied RTS ore truck silhouette, no turret, no long barrel and no real mining brand marks."
    root["meshBudget"] = "target 11 / max 16 major parts"

    add_cube("low_shadow_underframe", (0, 0, 0.18), (2.45, 1.62, 0.24), mats["shadow"], root)
    hull = add_cube("low_wide_utility_hull", (0, 0, 0.62), (2.15, 1.28, 0.64), mats["hull"], root)
    hull["readCue"] = "wide non-combat utility body"
    hopper = add_cube("rear_half_open_silo_hopper", (0, 0.42, 1.05), (1.22, 0.66, 0.66), mats["hopper"], root)
    hopper["readCue"] = "rear silt storage hopper"

    add_cube("left_continuous_tread", (-1.18, 0, 0.38), (0.28, 1.72, 0.42), mats["tread"], root)
    add_cube("right_continuous_tread", (1.18, 0, 0.38), (0.28, 1.72, 0.42), mats["tread"], root)
    add_cube("front_sifter_head", (0, -1.00, 0.55), (1.55, 0.34, 0.34), mats["comb"], root)

    for index, x in enumerate((-0.58, -0.29, 0.0, 0.29, 0.58), start=1):
        tooth = add_cube(f"sifter_tooth_{index}", (x, -1.27, 0.38), (0.10, 0.44, 0.18), mats["comb"], root)
        tooth["readCue"] = "front silt comb tooth"

    add_cube("cyan_scan_bar_over_sifter", (0, -0.82, 0.86), (1.34, 0.08, 0.12), mats["glow"], root)
    add_cube("left_hopper_status_light", (-0.72, 0.84, 1.15), (0.14, 0.08, 0.18), mats["glow"], root)
    add_cube("right_hopper_status_light", (0.72, 0.84, 1.15), (0.14, 0.08, 0.18), mats["glow"], root)
    add_cylinder("rear_utility_exhaust_stub", (0, 0.94, 1.03), 0.13, 0.34, 8, mats["trim"], root, rotation=(math.radians(90), 0, 0), scale_top=0.75)

    bpy.ops.object.light_add(type="AREA", location=(-3.6, -5.6, 5.2))
    light = bpy.context.object
    light.name = f"{PREFIX}_preview_key_light"
    light.data.energy = 420
    light.data.size = 4.8

    bpy.ops.object.camera_add(location=(5.7, -7.3, 4.7), rotation=(math.radians(58), 0, math.radians(38)))
    camera = bpy.context.object
    bpy.context.scene.camera = camera
    camera.name = f"{PREFIX}_preview_camera"
    camera.data.lens = 34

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
