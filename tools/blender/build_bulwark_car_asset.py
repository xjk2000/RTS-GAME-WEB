from __future__ import annotations

import math
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
BLEND_PATH = ROOT / "art/source/units/unit_bulwark_car.blend"
GLB_PATH = ROOT / "src/client/assets/units/unit_bulwark_car.glb"
PREVIEW_PATH = ROOT / "art/reviews/units/unit_bulwark_car.png"

PREFIX = "DA_UNIT_bulwark_car"
ASSET_ID = "unit_bulwark_car"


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
            bsdf.inputs["Roughness"].default_value = 0.80
        if "Metallic" in bsdf.inputs:
            bsdf.inputs["Metallic"].default_value = 0.24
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


def add_wedge_body(name: str, mat, root: bpy.types.Object) -> bpy.types.Object:
    width = 1.95
    length = 2.25
    front_top = 0.64
    rear_top = 1.12
    bottom = 0.36
    x = width / 2
    y = length / 2
    verts = [
        (-x, -y, bottom),
        (x, -y, bottom),
        (x, y, bottom),
        (-x, y, bottom),
        (-x, -y, front_top),
        (x, -y, front_top),
        (x, y, rear_top),
        (-x, y, rear_top),
    ]
    faces = [
        (0, 1, 2, 3),
        (0, 4, 5, 1),
        (1, 5, 6, 2),
        (2, 6, 7, 3),
        (3, 7, 4, 0),
        (4, 7, 6, 5),
    ]
    mesh = bpy.data.meshes.new(f"{PREFIX}_{name}_mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(f"{PREFIX}_{name}", mesh)
    bpy.context.collection.objects.link(obj)
    obj["readCue"] = "heavy low wedge body, not a tank turret platform"
    if mat is not None:
        obj.data.materials.append(mat)
    return link_to_root(obj, root)


def create_asset() -> None:
    reset_scene()

    mats = {
        "shadow": make_mat("DA_mat_bulwark_dark_ground_shadow", (0.042, 0.048, 0.052, 1)),
        "body": make_mat("DA_mat_bulwark_heavy_wedge_body", (0.20, 0.34, 0.34, 1)),
        "armor": make_mat("DA_mat_bulwark_layered_side_armor", (0.13, 0.22, 0.24, 1)),
        "tread": make_mat("DA_mat_bulwark_wide_treads", (0.055, 0.065, 0.067, 1)),
        "plate": make_mat("DA_mat_bulwark_front_breach_plate", (0.76, 0.58, 0.25, 1), (0.09, 0.05, 0.01, 1), 0.06),
        "glow": make_mat("DA_mat_bulwark_cyan_stress_lines", (0.24, 0.90, 0.84, 1), (0.16, 0.78, 0.72, 1), 0.95),
    }

    root = bpy.data.objects.new(f"{PREFIX}_ROOT", None)
    bpy.context.collection.objects.link(root)
    root["assetId"] = ASSET_ID
    root["originalityGuardrails"] = "Original breach vehicle; no copied classic RTS tank silhouette, no real main battle tank turret, no long cannon and no harvester hopper shape."
    root["meshBudget"] = "target 10 / max 16 major parts"

    add_cube("low_rectangular_shadow", (0, 0.02, 0.12), (2.72, 2.50, 0.10), mats["shadow"], root)
    body = add_wedge_body("wedge_body", mats["body"], root)
    body["readCue"] = "wedge_body"

    left_tread = add_cube("left_wide_tread", (-1.18, 0.04, 0.42), (0.38, 2.34, 0.54), mats["tread"], root)
    right_tread = add_cube("right_wide_tread", (1.18, 0.04, 0.42), (0.38, 2.34, 0.54), mats["tread"], root)
    left_tread["readCue"] = "wide_treads"
    right_tread["readCue"] = "wide_treads"

    breach = add_cube("front_breach_plate", (0, -1.22, 0.58), (2.08, 0.24, 0.86), mats["plate"], root, rotation=(math.radians(-12), 0, 0))
    breach["readCue"] = "breach_plate"
    add_cube("left_breach_tooth", (-0.62, -1.42, 0.42), (0.30, 0.38, 0.28), mats["plate"], root, rotation=(math.radians(-12), 0, 0))
    add_cube("center_breach_tooth", (0, -1.45, 0.40), (0.36, 0.42, 0.30), mats["plate"], root, rotation=(math.radians(-12), 0, 0))
    add_cube("right_breach_tooth", (0.62, -1.42, 0.42), (0.30, 0.38, 0.28), mats["plate"], root, rotation=(math.radians(-12), 0, 0))

    add_cube("left_layered_side_armor", (-0.93, -0.02, 0.86), (0.20, 1.70, 0.28), mats["armor"], root)
    add_cube("right_layered_side_armor", (0.93, -0.02, 0.86), (0.20, 1.70, 0.28), mats["armor"], root)
    add_cube("low_rear_engine_block", (0, 0.92, 0.88), (1.12, 0.38, 0.34), mats["armor"], root)
    add_cube("top_cyan_stress_line", (0, -0.10, 1.08), (0.12, 1.16, 0.06), mats["glow"], root)
    add_cube("front_plate_warning_slit", (0, -1.36, 0.82), (1.28, 0.055, 0.08), mats["glow"], root)
    add_cylinder("rear_low_exhaust_left", (-0.38, 1.20, 0.80), 0.08, 0.26, 8, mats["armor"], root, rotation=(math.radians(90), 0, 0))
    add_cylinder("rear_low_exhaust_right", (0.38, 1.20, 0.80), 0.08, 0.26, 8, mats["armor"], root, rotation=(math.radians(90), 0, 0))

    bpy.ops.object.light_add(type="AREA", location=(-3.8, -5.8, 5.1))
    light = bpy.context.object
    light.name = f"{PREFIX}_preview_key_light"
    light.data.energy = 440
    light.data.size = 4.8

    bpy.ops.object.camera_add(location=(5.6, -7.2, 4.6), rotation=(math.radians(58), 0, math.radians(37)))
    camera = bpy.context.object
    bpy.context.scene.camera = camera
    camera.name = f"{PREFIX}_preview_camera"
    camera.data.lens = 36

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
