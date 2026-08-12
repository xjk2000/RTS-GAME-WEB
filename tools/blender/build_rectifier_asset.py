from __future__ import annotations

import math
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
BLEND_PATH = ROOT / "art/source/buildings/building_rectifier_lowpoly.blend"
GLB_PATH = ROOT / "src/client/assets/buildings/building_rectifier_lowpoly.glb"
PREVIEW_PATH = ROOT / "art/reviews/buildings/building_rectifier_lowpoly.png"

PREFIX = "DA_BLD_rectifier"
ASSET_ID = "building_rectifier_lowpoly"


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
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.name = f"{PREFIX}_{name}"
    obj.dimensions = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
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


def add_unload_ramp(root: bpy.types.Object, mat) -> bpy.types.Object:
    # 斜坡用单独可编辑 wedge mesh，避免导出后只是普通方块；这是整流站的主要玩法读法。
    width = 1.35
    front_y = -2.22
    back_y = -1.23
    z0 = 0.12
    z1 = 0.58
    verts = [
        (-width / 2, front_y, z0),
        (width / 2, front_y, z0),
        (-width / 2, back_y, z0),
        (width / 2, back_y, z0),
        (-width / 2, back_y, z1),
        (width / 2, back_y, z1),
    ]
    faces = [
        (0, 1, 3, 2),
        (2, 3, 5, 4),
        (0, 2, 4),
        (1, 5, 3),
        (0, 4, 5, 1),
    ]
    mesh = bpy.data.meshes.new(f"{PREFIX}_unload_ramp_mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(f"{PREFIX}_unload_ramp", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return link_to_root(obj, root)


def add_tank(x: float, root: bpy.types.Object, mats: dict[str, bpy.types.Material]) -> None:
    add_cylinder("processing_tank_body", (x, -0.55, 1.44), 0.52, 2.18, 12, mats["tank"], root, scale_top=0.92)
    add_cylinder("processing_tank_cap", (x, -0.55, 2.68), 0.34, 0.3, 12, mats["glow"], root, scale_top=0.68)
    add_cylinder("tank_side_gauge", (x + (0.54 if x < 0 else -0.54), -0.55, 1.76), 0.08, 1.28, 6, mats["accent"], root)


def create_asset() -> None:
    reset_scene()

    mats = {
        "shadow": make_mat("DA_mat_rectifier_dark_slab", (0.06, 0.10, 0.11, 1)),
        "platform": make_mat("DA_mat_rectifier_platform", (0.25, 0.45, 0.40, 1)),
        "tank": make_mat("DA_mat_rectifier_ceramic_tank", (0.36, 0.55, 0.48, 1)),
        "pipe": make_mat("DA_mat_rectifier_warm_pipe", (0.78, 0.58, 0.22, 1), (0.16, 0.10, 0.02, 1), 0.18),
        "accent": make_mat("DA_mat_rectifier_signal_teal", (0.23, 0.86, 0.78, 1), (0.20, 0.78, 0.72, 1), 0.82),
        "glow": make_mat("DA_mat_rectifier_cap_glow", (0.38, 0.95, 0.78, 1), (0.35, 0.95, 0.72, 1), 1.15),
    }

    root = bpy.data.objects.new(f"{PREFIX}_ROOT", None)
    bpy.context.collection.objects.link(root)
    root["assetId"] = ASSET_ID
    root["originalityGuardrails"] = "No recognizable existing RTS refinery silhouette, no conveyor ore piles, no copied industrial decals."
    root["meshBudget"] = "target 11 / max 16 major parts"

    add_cube("low_foundation", (0, 0, 0.16), (4.12, 3.36, 0.32), mats["shadow"], root)
    add_cube("processing_deck", (0, 0.22, 0.64), (3.42, 1.95, 0.74), mats["platform"], root)
    add_unload_ramp(root, mats["pipe"])

    for tank_x in (-1.02, 1.02):
        add_tank(tank_x, root, mats)

    add_cylinder("front_cross_pipe", (0, -1.6, 1.18), 0.13, 3.12, 12, mats["pipe"], root, rotation=(0, math.radians(90), 0))
    add_cylinder("rear_balance_pipe", (0, 0.63, 1.0), 0.1, 2.42, 10, mats["pipe"], root, rotation=(0, math.radians(90), 0))
    add_cube("left_service_conduit", (-1.74, 0.34, 0.84), (0.24, 1.36, 0.22), mats["pipe"], root)
    add_cube("right_service_conduit", (1.74, 0.34, 0.84), (0.24, 1.36, 0.22), mats["pipe"], root)
    add_cube("unload_identity_light", (0, -1.94, 0.72), (1.18, 0.08, 0.18), mats["accent"], root)

    bpy.ops.object.light_add(type="AREA", location=(-3.8, -5.5, 6.5))
    light = bpy.context.object
    light.name = f"{PREFIX}_preview_key_light"
    light.data.energy = 430
    light.data.size = 5.2

    bpy.ops.object.camera_add(location=(6.1, -7.8, 5.5), rotation=(math.radians(58), 0, math.radians(38)))
    camera = bpy.context.object
    bpy.context.scene.camera = camera
    camera.name = f"{PREFIX}_preview_camera"
    camera.data.lens = 42

    bpy.context.scene.render.engine = "BLENDER_EEVEE"
    bpy.context.scene.render.resolution_x = 1400
    bpy.context.scene.render.resolution_y = 1000
    bpy.context.scene.eevee.taa_render_samples = 32

    BLEND_PATH.parent.mkdir(parents=True, exist_ok=True)
    GLB_PATH.parent.mkdir(parents=True, exist_ok=True)
    PREVIEW_PATH.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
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
