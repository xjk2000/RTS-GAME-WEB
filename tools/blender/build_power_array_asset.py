from __future__ import annotations

import math
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
BLEND_PATH = ROOT / "art/source/buildings/building_power_array_lowpoly.blend"
GLB_PATH = ROOT / "src/client/assets/buildings/building_power_array_lowpoly.glb"
PREVIEW_PATH = ROOT / "art/reviews/buildings/building_power_array_lowpoly.png"

PREFIX = "DA_BLD_power_array"
ASSET_ID = "building_power_array_lowpoly"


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
            bsdf.inputs["Metallic"].default_value = 0.10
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
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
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


def add_panel(index: int, angle: float, root: bpy.types.Object, mats: dict[str, bpy.types.Material]) -> None:
    radius = 1.12
    x = math.cos(angle) * radius
    y = math.sin(angle) * radius
    yaw = angle + math.pi / 2

    # 每片板面由暗色背板 + 发光切线组成，俯视可读为“展开阵列”，不借用烟囱/燃烧语义。
    panel = add_cube(
        f"tilted_panel_{index}",
        (x, y, 0.95),
        (1.36, 0.12, 0.9),
        mats["panel"],
        root,
        rotation=(math.radians(15), 0, yaw),
    )
    panel["readCue"] = "tilted power collection panel"

    add_cube(
        f"panel_glow_strip_{index}",
        (x + math.cos(angle) * 0.04, y + math.sin(angle) * 0.04, 1.25),
        (1.18, 0.055, 0.065),
        mats["glow"],
        root,
        rotation=(math.radians(15), 0, yaw),
    )

    support_x = math.cos(angle) * 0.72
    support_y = math.sin(angle) * 0.72
    add_cube(
        f"angled_support_spine_{index}",
        (support_x, support_y, 0.58),
        (0.18, 0.16, 1.08),
        mats["trim"],
        root,
        rotation=(math.radians(21), 0, yaw),
    )

    add_cylinder(
        f"low_wire_conduit_{index}",
        (math.cos(angle) * 0.54, math.sin(angle) * 0.54, 0.38),
        0.035,
        1.22,
        6,
        mats["glow"],
        root,
        rotation=(0, math.radians(90), angle),
    )


def create_asset() -> None:
    reset_scene()

    mats = {
        "shadow": make_mat("DA_mat_power_dark_base", (0.055, 0.09, 0.10, 1)),
        "deck": make_mat("DA_mat_power_field_deck", (0.22, 0.40, 0.36, 1)),
        "panel": make_mat("DA_mat_power_matte_panel", (0.16, 0.30, 0.29, 1), (0.03, 0.10, 0.09, 1), 0.10),
        "trim": make_mat("DA_mat_power_warm_support", (0.78, 0.60, 0.24, 1), (0.12, 0.08, 0.02, 1), 0.12),
        "glow": make_mat("DA_mat_power_low_cyan_line", (0.30, 0.96, 0.86, 1), (0.28, 0.92, 0.82, 1), 1.05),
        "coil": make_mat("DA_mat_power_central_coil", (0.35, 0.86, 0.72, 1), (0.28, 0.95, 0.75, 1), 1.28),
    }

    root = bpy.data.objects.new(f"{PREFIX}_ROOT", None)
    bpy.context.collection.objects.link(root)
    root["assetId"] = ASSET_ID
    root["originalityGuardrails"] = "No nuclear symbol, no smoke stacks, no copied classic RTS power-plant twin-tower layout."
    root["meshBudget"] = "target 9 / max 14 major parts"

    add_cylinder("hex_foundation_shadow", (0, 0, 0.14), 1.86, 0.28, 6, mats["shadow"], root)
    add_cylinder("tri_field_deck", (0, 0, 0.38), 1.48, 0.36, 12, mats["deck"], root, scale_top=0.92)
    add_cylinder("central_conversion_core", (0, 0, 1.12), 0.34, 1.42, 10, mats["coil"], root, scale_top=0.76)
    add_cylinder("central_low_ring", (0, 0, 0.72), 0.68, 0.08, 16, mats["glow"], root)
    add_cube("rear_service_spine", (0, 1.54, 0.55), (0.34, 0.74, 0.34), mats["trim"], root)

    for index, angle in enumerate((math.radians(90), math.radians(210), math.radians(330)), start=1):
        add_panel(index, angle, root, mats)

    bpy.ops.object.light_add(type="AREA", location=(-3.8, -5.6, 6.8))
    light = bpy.context.object
    light.name = f"{PREFIX}_preview_key_light"
    light.data.energy = 420
    light.data.size = 5.4

    bpy.ops.object.camera_add(location=(5.7, -7.2, 5.1), rotation=(math.radians(58), 0, math.radians(39)))
    camera = bpy.context.object
    bpy.context.scene.camera = camera
    camera.name = f"{PREFIX}_preview_camera"
    camera.data.lens = 46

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
