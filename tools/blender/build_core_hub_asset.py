from __future__ import annotations

import math
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
BLEND_PATH = ROOT / "art/source/buildings/building_core_hub_lowpoly.blend"
GLB_PATH = ROOT / "src/client/assets/buildings/building_core_hub_lowpoly.glb"
PREVIEW_PATH = ROOT / "art/reviews/buildings/building_core_hub_lowpoly.png"

PREFIX = "DA_BLD_core_hub"
ASSET_ID = "building_core_hub_lowpoly"


def reset_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.context.scene.unit_settings.scale_length = 1


def make_mat(name: str, color: tuple[float, float, float, float], emission: tuple[float, float, float, float] | None = None, strength: float = 0.0):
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
            bsdf.inputs["Metallic"].default_value = 0.08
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


def add_cube(name: str, location: tuple[float, float, float], scale: tuple[float, float, float], mat, root: bpy.types.Object) -> bpy.types.Object:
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
    scale_top: float = 1.0,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location)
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


def add_beacon(x: float, y: float, root: bpy.types.Object, mats: dict[str, bpy.types.Material]) -> None:
    add_cylinder("corner_beacon_base", (x, y, 0.58), 0.26, 0.58, 5, mats["trim"], root)
    add_cylinder("corner_beacon_light", (x, y, 1.08), 0.14, 0.48, 5, mats["glow"], root, scale_top=0.72)


def add_brace(angle: float, root: bpy.types.Object, mats: dict[str, bpy.types.Material]) -> None:
    length = 4.5
    width = 0.36
    x = math.cos(angle) * 0.55
    y = math.sin(angle) * 0.55
    brace = add_cube("cross_brace", (x, y, 1.18), (length, width, 0.34), mats["structure"], root)
    brace.rotation_euler[2] = angle

    pad_x = math.cos(angle) * 2.22
    pad_y = math.sin(angle) * 2.22
    pad = add_cube("outer_support_pad", (pad_x, pad_y, 0.34), (0.92, 0.62, 0.42), mats["shadow"], root)
    pad.rotation_euler[2] = angle


def create_asset() -> None:
    reset_scene()

    mats = {
        "shadow": make_mat("DA_mat_saltglass_shadow", (0.07, 0.11, 0.12, 1)),
        "structure": make_mat("DA_mat_ceramic_structure", (0.27, 0.50, 0.46, 1)),
        "trim": make_mat("DA_mat_warm_trim", (0.86, 0.66, 0.24, 1), (0.22, 0.15, 0.02, 1), 0.22),
        "glow": make_mat("DA_mat_low_cyan_glow", (0.32, 0.96, 0.86, 1), (0.30, 0.95, 0.85, 1), 1.35),
        "dark": make_mat("DA_mat_dark_joint", (0.10, 0.15, 0.16, 1)),
    }

    root = bpy.data.objects.new(f"{PREFIX}_ROOT", None)
    bpy.context.collection.objects.link(root)
    root["assetId"] = ASSET_ID
    root["originalityGuardrails"] = "No recognizable existing RTS main-base silhouette, no real political symbols, no copied logos."
    root["meshBudget"] = "target 12 / max 18 major parts"

    # Blender uses Z-up; exported GLB is consumed by Three.js directly as visual-only replacement.
    add_cube("square_foundation", (0, 0, 0.16), (4.85, 4.85, 0.32), mats["shadow"], root)
    add_cylinder("octagonal_lower_core", (0, 0, 0.74), 2.18, 0.92, 8, mats["structure"], root, scale_top=0.86)
    add_cylinder("octagonal_upper_core", (0, 0, 1.52), 1.18, 0.78, 8, mats["trim"], root, scale_top=0.78)
    add_cylinder("vertical_energy_spire", (0, 0, 2.62), 0.34, 1.82, 6, mats["glow"], root, scale_top=0.58)
    add_cylinder("spire_cap", (0, 0, 3.68), 0.24, 0.32, 6, mats["trim"], root, scale_top=0.72)

    for angle in (0, math.pi / 2, math.pi, math.pi * 1.5):
        add_brace(angle, root, mats)

    for x in (-2.16, 2.16):
        for y in (-2.16, 2.16):
            add_beacon(x, y, root, mats)

    add_cylinder("core_glow_ring", (0, 0, 2.06), 0.9, 0.08, 16, mats["glow"], root)
    add_cube("front_identity_slot", (0, -2.48, 0.74), (1.25, 0.08, 0.22), mats["glow"], root)

    bpy.ops.object.light_add(type="AREA", location=(-3.5, -5.2, 7.5))
    light = bpy.context.object
    light.name = f"{PREFIX}_preview_key_light"
    light.data.energy = 450
    light.data.size = 5.5

    bpy.ops.object.camera_add(location=(5.8, -7.4, 5.8), rotation=(math.radians(60), 0, math.radians(40)))
    camera = bpy.context.object
    bpy.context.scene.camera = camera
    camera.name = f"{PREFIX}_preview_camera"
    camera.data.lens = 55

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
