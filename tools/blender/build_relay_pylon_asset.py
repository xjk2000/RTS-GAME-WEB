from __future__ import annotations

import math
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
BLEND_PATH = ROOT / "art/source/buildings/building_relay_pylon_lowpoly.blend"
GLB_PATH = ROOT / "src/client/assets/buildings/building_relay_pylon_lowpoly.glb"
PREVIEW_PATH = ROOT / "art/reviews/buildings/building_relay_pylon_lowpoly.png"

PREFIX = "DA_BLD_relay_pylon"
ASSET_ID = "building_relay_pylon_lowpoly"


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
            bsdf.inputs["Roughness"].default_value = 0.70
        if "Metallic" in bsdf.inputs:
            bsdf.inputs["Metallic"].default_value = 0.16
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
        major_segments=18,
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
        "shadow": make_mat("DA_mat_relay_dark_footing", (0.045, 0.060, 0.068, 1)),
        "deck": make_mat("DA_mat_relay_ring_deck", (0.16, 0.30, 0.32, 1)),
        "spine": make_mat("DA_mat_relay_thin_hex_spine", (0.34, 0.48, 0.46, 1)),
        "cap": make_mat("DA_mat_relay_dark_caps", (0.09, 0.14, 0.16, 1)),
        "trim": make_mat("DA_mat_relay_warm_crossbars", (0.72, 0.56, 0.24, 1), (0.08, 0.05, 0.01, 1), 0.08),
        "glow": make_mat("DA_mat_relay_network_cyan", (0.26, 0.96, 0.88, 1), (0.22, 0.92, 0.84, 1), 1.30),
        "field": make_mat("DA_mat_relay_soft_network_field", (0.16, 0.72, 0.66, 0.62), (0.08, 0.44, 0.38, 1), 0.55),
    }

    root = bpy.data.objects.new(f"{PREFIX}_ROOT", None)
    bpy.context.collection.objects.link(root)
    root["assetId"] = ASSET_ID
    root["originalityGuardrails"] = "Thin relay beacon only; no cannon barrel, heavy armor, real telecom tower copy or faction emblem."
    root["meshBudget"] = "target 8 / max 12 major parts"

    add_cylinder("hex_footing_shadow", (0, 0, 0.12), 1.04, 0.24, 6, mats["shadow"], root)
    add_cylinder("low_ring_base", (0, 0, 0.36), 0.82, 0.28, 12, mats["deck"], root, scale_top=0.88)
    add_torus("flat_network_base_ring", (0, 0, 0.56), 0.70, 0.035, mats["glow"], root)

    spine = add_cylinder("thin_hex_beacon_spine", (0, 0, 1.96), 0.17, 2.72, 6, mats["spine"], root, scale_top=0.72)
    spine["readCue"] = "thin vertical relay beacon"
    add_cylinder("lower_dark_collar", (0, 0, 0.82), 0.29, 0.16, 6, mats["cap"], root)
    add_cylinder("upper_dark_collar", (0, 0, 3.18), 0.25, 0.16, 6, mats["cap"], root)

    top_ring = add_torus("top_signal_ring", (0, 0, 3.42), 0.46, 0.045, mats["glow"], root)
    top_ring["readCue"] = "network projection ring"
    add_cylinder("small_top_beacon", (0, 0, 3.78), 0.12, 0.36, 6, mats["glow"], root, scale_top=0.58)

    # 两根横梁像“投射天线”，刻意保持轻薄，避免读成炮塔或厚重防御设施。
    cross_a = add_cube("east_west_projector_crossbar", (0, 0, 2.62), (1.28, 0.10, 0.10), mats["trim"], root)
    cross_a["readCue"] = "light relay crossbar"
    add_cube("north_south_projector_crossbar", (0, 0, 2.46), (1.04, 0.08, 0.08), mats["trim"], root, rotation=(0, 0, math.radians(90)))

    add_cylinder("diagonal_low_signal_wire_a", (0.31, 0.31, 1.70), 0.025, 1.72, 6, mats["glow"], root, rotation=(math.radians(41), math.radians(0), math.radians(45)))
    add_cylinder("diagonal_low_signal_wire_b", (-0.31, 0.31, 1.70), 0.025, 1.72, 6, mats["glow"], root, rotation=(math.radians(41), math.radians(0), math.radians(-45)))

    bpy.ops.object.light_add(type="AREA", location=(-3.5, -5.8, 6.2))
    light = bpy.context.object
    light.name = f"{PREFIX}_preview_key_light"
    light.data.energy = 430
    light.data.size = 5.0

    bpy.ops.object.camera_add(location=(6.7, -8.8, 6.3), rotation=(math.radians(59), 0, math.radians(38)))
    camera = bpy.context.object
    bpy.context.scene.camera = camera
    camera.name = f"{PREFIX}_preview_camera"
    camera.data.lens = 32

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
