from __future__ import annotations

import math
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
BLEND_PATH = ROOT / "art/source/buildings/building_assembly_dock_lowpoly.blend"
GLB_PATH = ROOT / "src/client/assets/buildings/building_assembly_dock_lowpoly.glb"
PREVIEW_PATH = ROOT / "art/reviews/buildings/building_assembly_dock_lowpoly.png"

PREFIX = "DA_BLD_assembly_dock"
ASSET_ID = "building_assembly_dock_lowpoly"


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
            bsdf.inputs["Roughness"].default_value = 0.74
        if "Metallic" in bsdf.inputs:
            bsdf.inputs["Metallic"].default_value = 0.18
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
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location, rotation=rotation)
    obj = bpy.context.object
    obj.name = f"{PREFIX}_{name}"
    if mat is not None:
        obj.data.materials.append(mat)
    return link_to_root(obj, root)


def create_asset() -> None:
    reset_scene()

    mats = {
        "shadow": make_mat("DA_mat_assembly_dark_foundation", (0.048, 0.061, 0.066, 1)),
        "deck": make_mat("DA_mat_assembly_scored_deck", (0.16, 0.25, 0.27, 1)),
        "wall": make_mat("DA_mat_assembly_heavy_side_walls", (0.27, 0.39, 0.40, 1)),
        "cap": make_mat("DA_mat_assembly_wall_caps", (0.10, 0.16, 0.18, 1)),
        "rail": make_mat("DA_mat_assembly_floor_tracks", (0.68, 0.54, 0.28, 1), (0.08, 0.055, 0.02, 1), 0.08),
        "gantry": make_mat("DA_mat_assembly_offset_gantry", (0.42, 0.54, 0.50, 1)),
        "cab": make_mat("DA_mat_assembly_crane_cab", (0.12, 0.20, 0.22, 1)),
        "glow": make_mat("DA_mat_assembly_exit_cyan", (0.20, 0.92, 0.88, 1), (0.18, 0.88, 0.82, 1), 1.15),
        "hook": make_mat("DA_mat_assembly_lift_hook", (0.82, 0.62, 0.24, 1), (0.10, 0.06, 0.01, 1), 0.08),
    }

    root = bpy.data.objects.new(f"{PREFIX}_ROOT", None)
    bpy.context.collection.objects.link(root)
    root["assetId"] = ASSET_ID
    root["originalityGuardrails"] = "Open U-shaped dock with offset gantry; no classic tank factory facade, no real-world military emblem."
    root["meshBudget"] = "target 13 / max 20 major parts"

    foundation = add_cube("low_rectangular_foundation_shadow", (0, 0, 0.11), (4.05, 4.05, 0.22), mats["shadow"], root)
    foundation["readCue"] = "4x4 dock footprint"
    add_cube("open_u_floor_deck", (0, 0.08, 0.34), (3.58, 3.48, 0.24), mats["deck"], root)

    left_wall = add_cube("left_heavy_dock_wall", (-1.66, 0.08, 0.95), (0.42, 3.18, 1.22), mats["wall"], root)
    left_wall["readCue"] = "left side of U-shaped vehicle dock"
    right_wall = add_cube("right_heavy_dock_wall", (1.66, 0.08, 0.95), (0.42, 3.18, 1.22), mats["wall"], root)
    right_wall["readCue"] = "right side of U-shaped vehicle dock"
    rear_wall = add_cube("rear_assembly_service_wall", (0, 1.48, 1.08), (3.74, 0.44, 1.48), mats["wall"], root)
    rear_wall["readCue"] = "closed rear service wall, open exit faces front"

    add_cube("left_dark_wall_cap", (-1.66, 0.08, 1.66), (0.48, 3.26, 0.18), mats["cap"], root)
    add_cube("right_dark_wall_cap", (1.66, 0.08, 1.66), (0.48, 3.26, 0.18), mats["cap"], root)
    add_cube("rear_dark_wall_cap", (0, 1.48, 1.86), (3.82, 0.50, 0.20), mats["cap"], root)

    front_track_l = add_cube("left_vehicle_floor_track_to_exit", (-0.48, -0.30, 0.53), (0.16, 2.84, 0.10), mats["rail"], root)
    front_track_l["readCue"] = "parallel vehicle track aiming at open exit"
    front_track_r = add_cube("right_vehicle_floor_track_to_exit", (0.48, -0.30, 0.53), (0.16, 2.84, 0.10), mats["rail"], root)
    front_track_r["readCue"] = "parallel vehicle track aiming at open exit"
    add_cube("front_exit_light_bar", (0, -1.83, 0.76), (1.72, 0.08, 0.16), mats["glow"], root)

    gantry_post = add_cube("offset_gantry_post", (-1.18, 1.16, 1.76), (0.22, 0.28, 1.78), mats["gantry"], root)
    gantry_post["readCue"] = "offset crane support, not a symmetric factory face"
    gantry_arm = add_cube("offset_gantry_arm_over_dock", (-0.28, 1.04, 2.42), (2.06, 0.22, 0.20), mats["gantry"], root)
    gantry_arm["readCue"] = "vehicle assembly crane arm"
    add_cube("small_crane_operator_cab", (-1.18, 0.78, 2.16), (0.44, 0.34, 0.36), mats["cab"], root)
    add_cube("hanging_lift_block", (0.48, 1.02, 2.05), (0.28, 0.22, 0.32), mats["hook"], root)
    add_cylinder("short_hanging_hook", (0.48, 1.02, 1.75), 0.055, 0.42, 8, mats["hook"], root)

    add_cube("left_exit_beacon", (-1.22, -1.76, 0.92), (0.18, 0.18, 0.46), mats["glow"], root)
    add_cube("right_exit_beacon", (1.22, -1.76, 0.92), (0.18, 0.18, 0.46), mats["glow"], root)

    bpy.ops.object.light_add(type="AREA", location=(-3.8, -5.8, 5.8))
    light = bpy.context.object
    light.name = f"{PREFIX}_preview_key_light"
    light.data.energy = 460
    light.data.size = 5.2

    bpy.ops.object.camera_add(location=(7.0, -8.4, 5.8), rotation=(math.radians(58), 0, math.radians(39)))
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
