from __future__ import annotations

import math
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[2]
BLEND_PATH = ROOT / "art/source/units/unit_line_skiff.blend"
GLB_PATH = ROOT / "src/client/assets/units/unit_line_skiff.glb"
PREVIEW_PATH = ROOT / "art/reviews/units/unit_line_skiff.png"

PREFIX = "DA_UNIT_line_skiff"
ASSET_ID = "unit_line_skiff"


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
    scale_tip: float = 1.0,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location, rotation=rotation)
    obj = bpy.context.object
    obj.name = f"{PREFIX}_{name}"
    if scale_tip != 1:
        zmax = max(vertex.co.z for vertex in obj.data.vertices)
        for vertex in obj.data.vertices:
            if abs(vertex.co.z - zmax) < 0.001:
                vertex.co.x *= scale_tip
                vertex.co.y *= scale_tip
        obj.data.update()
    if mat is not None:
        obj.data.materials.append(mat)
    return link_to_root(obj, root)


def add_cylinder_between(
    name: str,
    start: tuple[float, float, float],
    end: tuple[float, float, float],
    radius: float,
    vertices: int,
    mat,
    root: bpy.types.Object,
) -> bpy.types.Object:
    start_vec = Vector(start)
    end_vec = Vector(end)
    midpoint = (start_vec + end_vec) * 0.5
    direction = end_vec - start_vec
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=direction.length, location=midpoint)
    obj = bpy.context.object
    obj.name = f"{PREFIX}_{name}"
    obj.rotation_euler = direction.to_track_quat("Z", "Y").to_euler()
    if mat is not None:
        obj.data.materials.append(mat)
    return link_to_root(obj, root)


def create_asset() -> None:
    reset_scene()

    mats = {
        "shadow": make_mat("DA_mat_line_skiff_hover_shadow", (0.035, 0.045, 0.050, 1)),
        "hull": make_mat("DA_mat_line_skiff_slate_hull", (0.20, 0.38, 0.42, 1)),
        "nose": make_mat("DA_mat_line_skiff_forward_probe", (0.74, 0.58, 0.26, 1), (0.08, 0.05, 0.01, 1), 0.08),
        "fin": make_mat("DA_mat_line_skiff_side_stabilizers", (0.13, 0.24, 0.28, 1)),
        "glow": make_mat("DA_mat_line_skiff_cyan_line_sensor", (0.22, 0.92, 0.88, 1), (0.16, 0.82, 0.78, 1), 1.0),
        "trim": make_mat("DA_mat_line_skiff_warm_trim", (0.66, 0.48, 0.22, 1), (0.06, 0.04, 0.01, 1), 0.05),
    }

    root = bpy.data.objects.new(f"{PREFIX}_ROOT", None)
    bpy.context.collection.objects.link(root)
    root["assetId"] = ASSET_ID
    root["originalityGuardrails"] = "Original scout skiff; no copied RTS IFV/fast car/flying craft silhouette, no realistic vehicle brand, no tank turret and no long cannon."
    root["meshBudget"] = "target 8 / max 13 major parts"

    add_cube("thin_hover_shadow", (0, 0.05, 0.08), (0.72, 2.24, 0.08), mats["shadow"], root)
    hull = add_cube("slender_ceramic_hull", (0, 0.04, 0.42), (0.58, 1.86, 0.34), mats["hull"], root)
    hull["readCue"] = "long narrow low hull for scout speed"
    add_cube("raised_center_spine", (0, 0.10, 0.68), (0.30, 1.28, 0.22), mats["hull"], root)
    add_cube("rear_drive_pod", (0, 0.94, 0.44), (0.64, 0.32, 0.30), mats["trim"], root)

    probe = add_cylinder_between("forward_line_probe", (0, -0.78, 0.52), (0, -1.58, 0.62), 0.035, 8, mats["nose"], root)
    probe["readCue"] = "front probe, not a weapon barrel"
    add_cylinder("compact_probe_tip", (0, -1.66, 0.63), 0.075, 0.10, 8, mats["nose"], root, rotation=(math.radians(90), 0, 0), scale_tip=0.55)

    left_fin = add_cube("left_side_stabilizer_fin", (-0.58, -0.08, 0.37), (0.46, 0.82, 0.12), mats["fin"], root, rotation=(0, 0, math.radians(-12)))
    right_fin = add_cube("right_side_stabilizer_fin", (0.58, -0.08, 0.37), (0.46, 0.82, 0.12), mats["fin"], root, rotation=(0, 0, math.radians(12)))
    left_fin["readCue"] = "side stabilizer wing"
    right_fin["readCue"] = "side stabilizer wing"

    add_cube("left_rear_trim_tab", (-0.39, 0.82, 0.62), (0.16, 0.28, 0.10), mats["trim"], root, rotation=(0, 0, math.radians(-10)))
    add_cube("right_rear_trim_tab", (0.39, 0.82, 0.62), (0.16, 0.28, 0.10), mats["trim"], root, rotation=(0, 0, math.radians(10)))
    add_cube("cyan_top_sensor_line", (0, -0.10, 0.82), (0.08, 1.14, 0.06), mats["glow"], root)
    add_cube("cyan_front_scan_tick", (0, -1.12, 0.70), (0.36, 0.06, 0.06), mats["glow"], root)
    add_cube("rear_drive_glow", (0, 1.14, 0.48), (0.46, 0.06, 0.10), mats["glow"], root)

    bpy.ops.object.light_add(type="AREA", location=(-3.6, -5.6, 4.9))
    light = bpy.context.object
    light.name = f"{PREFIX}_preview_key_light"
    light.data.energy = 390
    light.data.size = 4.6

    bpy.ops.object.camera_add(location=(4.8, -6.9, 4.1), rotation=(math.radians(58), 0, math.radians(36)))
    camera = bpy.context.object
    bpy.context.scene.camera = camera
    camera.name = f"{PREFIX}_preview_camera"
    camera.data.lens = 40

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
