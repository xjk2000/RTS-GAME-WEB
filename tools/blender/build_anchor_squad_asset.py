from __future__ import annotations

import math
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[2]
BLEND_PATH = ROOT / "art/source/units/unit_anchor_squad.blend"
GLB_PATH = ROOT / "src/client/assets/units/unit_anchor_squad.glb"
PREVIEW_PATH = ROOT / "art/reviews/units/unit_anchor_squad.png"

PREFIX = "DA_UNIT_anchor_squad"
ASSET_ID = "unit_anchor_squad"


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


def add_uv_sphere(
    name: str,
    location: tuple[float, float, float],
    scale: tuple[float, float, float],
    mat,
    root: bpy.types.Object,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=5, radius=1, location=location)
    obj = bpy.context.object
    obj.name = f"{PREFIX}_{name}"
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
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
    depth = direction.length
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=midpoint)
    obj = bpy.context.object
    obj.name = f"{PREFIX}_{name}"
    obj.rotation_euler = direction.to_track_quat("Z", "Y").to_euler()
    if mat is not None:
        obj.data.materials.append(mat)
    return link_to_root(obj, root)


def create_asset() -> None:
    reset_scene()

    mats = {
        "base": make_mat("DA_mat_anchor_squad_formation_shadow", (0.045, 0.052, 0.058, 1)),
        "body": make_mat("DA_mat_anchor_squad_teal_capsules", (0.22, 0.44, 0.43, 1)),
        "helmet": make_mat("DA_mat_anchor_squad_light_helmets", (0.62, 0.72, 0.68, 1)),
        "lance": make_mat("DA_mat_anchor_squad_anchor_lances", (0.78, 0.60, 0.28, 1), (0.08, 0.05, 0.01, 1), 0.05),
        "glow": make_mat("DA_mat_anchor_squad_cyan_squad_link", (0.25, 0.92, 0.88, 1), (0.16, 0.82, 0.78, 1), 0.9),
    }

    root = bpy.data.objects.new(f"{PREFIX}_ROOT", None)
    bpy.context.collection.objects.link(root)
    root["assetId"] = ASSET_ID
    root["originalityGuardrails"] = "Original abstract anti-heavy squad; no realistic uniform, no national flag, no copied RTS infantry silhouette and no detailed real firearm."
    root["meshBudget"] = "target 9 / max 14 major parts"

    add_cylinder("triangular_squad_footprint", (0, 0.05, 0.035), 0.82, 0.055, 3, mats["base"], root, rotation=(0, 0, math.radians(60)))

    members = [
        ("lead", 0.0, -0.42, 0.0),
        ("left", -0.43, 0.31, math.radians(-13)),
        ("right", 0.43, 0.31, math.radians(13)),
    ]
    for name, x, y, yaw in members:
        body = add_cylinder(f"{name}_capsule_body", (x, y, 0.43), 0.15, 0.62, 10, mats["body"], root)
        body["readCue"] = "abstract capsule squad member"
        add_uv_sphere(f"{name}_rounded_helmet", (x, y, 0.79), (0.16, 0.16, 0.12), mats["helmet"], root)
        lance = add_cylinder_between(
            f"{name}_forward_anchor_lance",
            (x + math.sin(yaw) * 0.10, y + 0.02, 0.60),
            (x + math.sin(yaw) * 0.34, y - 0.88, 0.77),
            0.032,
            8,
            mats["lance"],
            root,
        )
        lance["readCue"] = "long anchor lance, not a firearm"
        tip = add_cube(
            f"{name}_compact_anchor_head",
            (x + math.sin(yaw) * 0.35, y - 0.96, 0.78),
            (0.22, 0.055, 0.18),
            mats["lance"],
            root,
            rotation=(0, 0, yaw),
        )
        tip["readCue"] = "compact anchor head silhouette"

    add_cube("cyan_triangle_squad_link", (0, 0.06, 0.075), (1.04, 0.045, 0.05), mats["glow"], root, rotation=(0, 0, math.radians(0)))

    bpy.ops.object.light_add(type="AREA", location=(-3.8, -5.4, 4.8))
    light = bpy.context.object
    light.name = f"{PREFIX}_preview_key_light"
    light.data.energy = 380
    light.data.size = 4.6

    bpy.ops.object.camera_add(location=(4.9, -6.8, 4.4), rotation=(math.radians(58), 0, math.radians(36)))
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
