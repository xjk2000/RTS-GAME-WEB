from __future__ import annotations

import math
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
BLEND_PATH = ROOT / "art/source/buildings/building_cutoff_tower_lowpoly.blend"
GLB_PATH = ROOT / "src/client/assets/buildings/building_cutoff_tower_lowpoly.glb"
PREVIEW_PATH = ROOT / "art/reviews/buildings/building_cutoff_tower_lowpoly.png"

PREFIX = "DA_BLD_cutoff_tower"
ASSET_ID = "building_cutoff_tower_lowpoly"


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
            bsdf.inputs["Roughness"].default_value = 0.72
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


def add_torus(
    name: str,
    location: tuple[float, float, float],
    major_radius: float,
    minor_radius: float,
    mat,
    root: bpy.types.Object,
    rotation: tuple[float, float, float] = (0, 0, 0),
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_torus_add(
        major_segments=24,
        minor_segments=6,
        location=location,
        major_radius=major_radius,
        minor_radius=minor_radius,
        rotation=rotation,
    )
    obj = bpy.context.object
    obj.name = f"{PREFIX}_{name}"
    if mat is not None:
        obj.data.materials.append(mat)
    return link_to_root(obj, root)


def create_asset() -> None:
    reset_scene()

    mats = {
        "shadow": make_mat("DA_mat_cutoff_dark_oct_footing", (0.045, 0.052, 0.058, 1)),
        "base": make_mat("DA_mat_cutoff_armored_low_base", (0.18, 0.27, 0.29, 1)),
        "shaft": make_mat("DA_mat_cutoff_short_tower_shaft", (0.32, 0.42, 0.40, 1)),
        "cap": make_mat("DA_mat_cutoff_dark_rotation_cap", (0.08, 0.12, 0.13, 1)),
        "head": make_mat("DA_mat_cutoff_wide_interceptor_head", (0.42, 0.49, 0.44, 1)),
        "slot": make_mat("DA_mat_cutoff_cyan_firing_slots", (0.18, 0.92, 0.86, 1), (0.14, 0.86, 0.78, 1), 1.25),
        "warning": make_mat("DA_mat_cutoff_low_power_amber", (0.96, 0.62, 0.18, 1), (0.82, 0.38, 0.04, 1), 0.72),
        "range": make_mat("DA_mat_cutoff_ground_warning_ring", (0.74, 0.28, 0.22, 0.74), (0.46, 0.10, 0.07, 1), 0.34),
    }

    root = bpy.data.objects.new(f"{PREFIX}_ROOT", None)
    bpy.context.collection.objects.link(root)
    root["assetId"] = ASSET_ID
    root["originalityGuardrails"] = (
        "Abstract interceptor tower; no copied RTS light tower/sentry/rotary gun silhouette, "
        "no real artillery carriage and no shared relay beacon profile."
    )
    root["meshBudget"] = "target 9 / max 14 major parts"

    footing = add_cylinder("octagonal_2x2_footing_shadow", (0, 0, 0.12), 1.05, 0.24, 8, mats["shadow"], root)
    footing["readCue"] = "compact 2x2 defensive footprint"
    add_cylinder("low_octagonal_warning_base", (0, 0, 0.36), 0.88, 0.32, 8, mats["base"], root, scale_top=0.78)
    range_ring = add_torus("ground_weapon_range_warning_ring", (0, 0, 0.55), 0.82, 0.035, mats["range"], root)
    range_ring["readCue"] = "selected weapon range identity"

    shaft = add_cylinder("short_tapered_tower_shaft", (0, 0, 1.24), 0.36, 1.36, 8, mats["shaft"], root, scale_top=0.72)
    shaft["readCue"] = "short tower body, not a tall relay beacon"
    add_cylinder("dark_rotating_collar", (0, 0, 1.98), 0.42, 0.22, 8, mats["cap"], root)

    # 横向截流器头只保留短发射槽，避免写实长炮管或经典哨戒炮造型。
    head = add_cube("wide_interceptor_turret_head", (0, -0.04, 2.20), (1.18, 0.58, 0.38), mats["head"], root)
    head["readCue"] = "broad abstract weapon head"
    add_cube("left_short_emitter_slot", (-0.43, -0.38, 2.20), (0.32, 0.20, 0.14), mats["slot"], root)
    add_cube("right_short_emitter_slot", (0.43, -0.38, 2.20), (0.32, 0.20, 0.14), mats["slot"], root)
    add_cube("central_cutoff_aperture", (0, -0.43, 2.20), (0.20, 0.16, 0.24), mats["slot"], root)

    add_cube("left_low_power_warning_fin", (-0.82, 0.10, 1.76), (0.16, 0.38, 0.54), mats["warning"], root, rotation=(0, 0, math.radians(14)))
    add_cube("right_low_power_warning_fin", (0.82, 0.10, 1.76), (0.16, 0.38, 0.54), mats["warning"], root, rotation=(0, 0, math.radians(-14)))
    add_cube("rear_service_counterweight", (0, 0.42, 2.16), (0.54, 0.24, 0.30), mats["cap"], root)

    bpy.ops.object.light_add(type="AREA", location=(-3.6, -5.5, 5.9))
    light = bpy.context.object
    light.name = f"{PREFIX}_preview_key_light"
    light.data.energy = 450
    light.data.size = 5.0

    bpy.ops.object.camera_add(location=(5.8, -7.2, 5.0), rotation=(math.radians(57), 0, math.radians(38)))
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
