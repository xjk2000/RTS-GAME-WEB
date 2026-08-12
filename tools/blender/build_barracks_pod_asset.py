from __future__ import annotations

import math
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
BLEND_PATH = ROOT / "art/source/buildings/building_barracks_pod_lowpoly.blend"
GLB_PATH = ROOT / "src/client/assets/buildings/building_barracks_pod_lowpoly.glb"
PREVIEW_PATH = ROOT / "art/reviews/buildings/building_barracks_pod_lowpoly.png"

PREFIX = "DA_BLD_barracks_pod"
ASSET_ID = "building_barracks_pod_lowpoly"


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
            bsdf.inputs["Roughness"].default_value = 0.78
        if "Metallic" in bsdf.inputs:
            bsdf.inputs["Metallic"].default_value = 0.12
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


def add_segment(index: int, x: float, root: bpy.types.Object, mats: dict[str, bpy.types.Material]) -> None:
    pod = add_cube(f"segmented_personnel_pod_{index}", (x, 0, 0.86), (0.86, 2.06, 0.82), mats["hull"], root)
    pod["readCue"] = "segmented personnel pod"

    add_cube(f"pod_roof_cap_{index}", (x, 0, 1.33), (0.74, 1.72, 0.22), mats["roof"], root)
    add_cube(f"pod_front_light_tick_{index}", (x, -1.08, 1.16), (0.52, 0.045, 0.08), mats["glow"], root)


def create_asset() -> None:
    reset_scene()

    mats = {
        "shadow": make_mat("DA_mat_barracks_dark_foundation", (0.055, 0.075, 0.082, 1)),
        "deck": make_mat("DA_mat_barracks_service_deck", (0.18, 0.31, 0.34, 1)),
        "hull": make_mat("DA_mat_barracks_pod_hull", (0.24, 0.43, 0.45, 1)),
        "roof": make_mat("DA_mat_barracks_matte_roof_caps", (0.11, 0.20, 0.23, 1)),
        "trim": make_mat("DA_mat_barracks_warm_trim", (0.72, 0.54, 0.23, 1), (0.08, 0.05, 0.01, 1), 0.08),
        "glow": make_mat("DA_mat_barracks_queue_cyan", (0.24, 0.92, 0.86, 1), (0.22, 0.90, 0.82, 1), 1.05),
        "door": make_mat("DA_mat_barracks_side_door", (0.05, 0.10, 0.11, 1), (0.01, 0.03, 0.03, 1), 0.04),
    }

    root = bpy.data.objects.new(f"{PREFIX}_ROOT", None)
    bpy.context.collection.objects.link(root)
    root["assetId"] = ASSET_ID
    root["originalityGuardrails"] = "No real-world barracks block, no flags/emblems, no U-shaped vehicle factory exit."
    root["meshBudget"] = "target 10 / max 15 major parts"

    add_cube("low_rectangular_foundation_shadow", (0, 0, 0.12), (3.28, 2.72, 0.24), mats["shadow"], root)
    add_cube("thin_service_deck", (0, 0, 0.36), (2.92, 2.34, 0.26), mats["deck"], root)
    add_cube("rear_low_connection_beam", (0, 0.92, 0.82), (2.82, 0.28, 0.34), mats["trim"], root)
    add_cube("front_queue_light_bar", (0, -1.22, 1.02), (2.48, 0.055, 0.12), mats["glow"], root)

    for index, x in enumerate((-0.96, 0.0, 0.96), start=1):
        add_segment(index, x, root, mats)

    door = add_cube("right_side_personnel_door", (1.61, -0.16, 0.68), (0.12, 0.74, 0.62), mats["door"], root)
    door["readCue"] = "side personnel door"
    add_cube("door_low_exit_lip", (1.82, -0.16, 0.28), (0.38, 0.86, 0.08), mats["trim"], root)

    bpy.ops.object.light_add(type="AREA", location=(-3.6, -5.4, 5.6))
    light = bpy.context.object
    light.name = f"{PREFIX}_preview_key_light"
    light.data.energy = 430
    light.data.size = 5.0

    bpy.ops.object.camera_add(location=(5.8, -7.3, 4.9), rotation=(math.radians(57), 0, math.radians(38)))
    camera = bpy.context.object
    bpy.context.scene.camera = camera
    camera.name = f"{PREFIX}_preview_camera"
    camera.data.lens = 44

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
