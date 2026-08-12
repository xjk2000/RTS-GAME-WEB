# Blender 建筑资产交接 Brief

| 状态 | 内容 |
| --- | --- |
| 覆盖范围 | 7 座冻结建筑 |
| 数据来源 | `src/client/buildingCatalog.ts`、`src/client/assets/buildingVisualSpecs.ts` |
| 当前资产状态 | 7 座冻结建筑均已有 Blender CLI 生成的 `.blend`/`.glb`，浏览器运行时会优先加载 GLB，失败时回退 Three.js 程序化低模 |
| GLB 接入目录 | `src/client/assets/buildings/{assetId}.glb`；不存在时状态为 `missing-source` 并自动回退程序化低模 |
| 原创要求 | 不复刻任何现有 RTS 的建筑外形、标志、UI、地图用途、声音或具体数值 |

## 总览矩阵

| 建筑 | ID | assetId | Blender 前缀 | 占地 | 高度 | 俯视剪影 | 建模 Brief | 原创禁区 | 部件预算 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 主控枢纽 | `core_hub` | `building_core_hub_lowpoly` | `DA_BLD_core_hub` | 5×5 | 4.2 | 高核心 + 四向支架 + 角部信标 | 八边形分层基座、细高能量芯、四向施工支架和四角信标；阵营色只作为发光槽位，保持远景唯一核心感。 | 不使用圆顶宫殿剪影<br/>不使用现实国徽/鹰徽/镰锤等政治符号<br/>不做可联想到既有 RTS 主基地的侧翼组合 | 12/18 |
| 整流站 | `rectifier` | `building_rectifier_lowpoly` | `DA_BLD_rectifier` | 4×4 | 3.1 | 双罐体 + 横向管线 + 卸载坡道 | 低矮处理平台、两个竖向储罐、粗横向管线和斜坡卸载口；整体读作相壤处理/卸载设施。 | 不复刻既有 RTS 矿厂/精炼设施的标志性轮廓<br/>不使用传送带矿石堆作为主视觉<br/>不照搬高识别度工业贴花组合 | 11/16 |
| 发电阵列 | `power_array` | `building_power_array_lowpoly` | `DA_BLD_power_array` | 3×3 | 2.7 | 展开板面 + 中央能量柱 + 斜撑 | 三片倾斜阵列板围绕中央转换芯，配细斜撑和低亮导线；强调供电场而不是燃烧或烟囱。 | 不使用核辐射标志<br/>不做现实电厂烟囱<br/>不复刻经典 RTS 电厂的双塔/锅炉布局 | 9/14 |
| 营备舱 | `barracks_pod` | `building_barracks_pod_lowpoly` | `DA_BLD_barracks_pod` | 3×3 | 1.9 | 分段长舱 + 侧门 + 队列灯条 | 三个模块化人员舱、低矮连接梁、侧门和队列灯条；比例小于装配坞，重点是人员集结。 | 不做现实兵营楼房<br/>不使用训练场旗帜/军徽作为主要识别<br/>不与装配坞共用 U 型出厂口 | 10/15 |
| 装配坞 | `assembly_dock` | `building_assembly_dock_lowpoly` | `DA_BLD_assembly_dock` | 4×4 | 2.4 | 开口 U 型坞 + 吊臂 + 底部轨道 | 开放 U 型装配空间、两侧厚墙、底部双轨和偏置吊臂；开口必须明确指向车辆出厂方向。 | 不做坦克工厂/战争工厂的门脸复刻<br/>不使用现实军工厂标识<br/>不把营备舱直接放大 | 13/20 |
| 中继柱 | `relay_pylon` | `building_relay_pylon_lowpoly` | `DA_BLD_relay_pylon` | 2×2 | 3.8 | 细高信标 + 环形基座 + 投射天线 | 细高六边柱、低矮环形基座、顶部信号环和交叉导线；读作脆弱扩张网络节点。 | 不出现炮管或厚重装甲块<br/>不做现实通讯塔复刻<br/>不使用可识别阵营徽标 | 8/12 |
| 截流塔 | `cutoff_tower` | `building_cutoff_tower_lowpoly` | `DA_BLD_cutoff_tower` | 2×2 | 3.0 | 武器塔身 + 可朝向炮头 + 警戒环 | 八边形低基座、短塔身、横向武器头和短发射槽；抽象为截流器，不写实成现实炮塔。 | 不复刻既有 RTS 光塔/哨戒炮/转管炮等标志性外形<br/>不使用真实火炮炮架细节<br/>不与中继柱共享细高信标轮廓 | 9/14 |

## 单体交接卡

### 主控枢纽 `core_hub`

- 玩法身份：基地心脏、施工网络源和胜负目标；不是普通生产楼。
- 摆放规则：出生点中心，周围预留十字形道路，让采集、施工和防御都能围绕它展开。
- 一眼读法：从远景先看最高的竖向核心，再看四向支架；它必须比其他建筑更高、更像控制节点。
- 风险信号：生命下降或被集火时应成为最高优先级警报，因为失守直接判负。
- 资产 ID：`building_core_hub_lowpoly`
- Blender 对象前缀：`DA_BLD_core_hub`
- 占地 / 高度：5×5 / 约 4.2
- 低模签名：octagonal_core_stack、cross_braces、corner_beacons
- 必须可读部件：基地最高点、胜负核心光、四向施工支架
- Mesh 预算：目标 12，上限 18 个主要部件
- 建模 Brief：八边形分层基座、细高能量芯、四向施工支架和四角信标；阵营色只作为发光槽位，保持远景唯一核心感。
- 原创禁区：不使用圆顶宫殿剪影；不使用现实国徽/鹰徽/镰锤等政治符号；不做可联想到既有 RTS 主基地的侧翼组合
- 验收点：开局可见；摧毁判负；选中显示建造网络

### 整流站 `rectifier`

- 玩法身份：经济接入口：缩短采析机往返，把地图资源变成可用余额。
- 摆放规则：贴近相壤矿线但留出卸载坡道，第二座通常落在扩张矿区边缘。
- 一眼读法：从远景读两个储罐和一条横向管线；卸载坡道必须朝向采集路线。
- 风险信号：被骚扰时收入下降最明显，警报应引导玩家保护矿线和卸载口。
- 资产 ID：`building_rectifier_lowpoly`
- Blender 对象前缀：`DA_BLD_rectifier`
- 占地 / 高度：4×4 / 约 3.1
- 低模签名：twin_tanks、cross_pipe、unload_ramp
- 必须可读部件：资源处理双罐、卸载坡道、矿线管道
- Mesh 预算：目标 11，上限 16 个主要部件
- 建模 Brief：低矮处理平台、两个竖向储罐、粗横向管线和斜坡卸载口；整体读作相壤处理/卸载设施。
- 原创禁区：不复刻既有 RTS 矿厂/精炼设施的标志性轮廓；不使用传送带矿石堆作为主视觉；不照搬高识别度工业贴花组合
- 验收点：采集入账守恒；死亡后不再卸载；卸载动线清楚

### 发电阵列 `power_array`

- 玩法身份：节奏保险丝：保证产线、防御和升级不因低电进入降效。
- 摆放规则：放在主基地内圈或安全侧翼，靠近主控但不要堵住出厂口和采集动线。
- 一眼读法：俯视时优先读三片展开板面和中央能量柱，不能读成兵营或车厂。
- 风险信号：电力不足时卡片、范围场和耗电建筑共同提示低电，玩家能立刻判断需要补电。
- 资产 ID：`building_power_array_lowpoly`
- Blender 对象前缀：`DA_BLD_power_array`
- 占地 / 高度：3×3 / 约 2.7
- 低模签名：tilted_panels、central_coil、support_spine
- 必须可读部件：展开板面、供电场、低亮导线
- Mesh 预算：目标 9，上限 14 个主要部件
- 建模 Brief：三片倾斜阵列板围绕中央转换芯，配细斜撑和低亮导线；强调供电场而不是燃烧或烟囱。
- 原创禁区：不使用核辐射标志；不做现实电厂烟囱；不复刻经典 RTS 电厂的双塔/锅炉布局
- 验收点：HUD 供需联动；低电警报；恢复后效率回满

### 营备舱 `barracks_pod`

- 玩法身份：早期人员产线：把经济转换成守矿、侦察和反重型窗口。
- 摆放规则：靠近主控外侧道路，门朝向前线或矿线，避免士兵出厂被建筑夹住。
- 一眼读法：长条分段舱体和侧门是第一识别点；尺寸要明显小于装配坞。
- 风险信号：队列灯条和集结线中断时，玩家应知道早期补兵能力被压制。
- 资产 ID：`building_barracks_pod_lowpoly`
- Blender 对象前缀：`DA_BLD_barracks_pod`
- 占地 / 高度：3×3 / 约 1.9
- 低模签名：segmented_pods、side_doors、queue_light_bar
- 必须可读部件：人员集结长舱、侧门、队列灯条
- Mesh 预算：目标 10，上限 15 个主要部件
- 建模 Brief：三个模块化人员舱、低矮连接梁、侧门和队列灯条；比例小于装配坞，重点是人员集结。
- 原创禁区：不做现实兵营楼房；不使用训练场旗帜/军徽作为主要识别；不与装配坞共用 U 型出厂口
- 验收点：锚枪班可生产；取消退款；集结点出厂有效

### 装配坞 `assembly_dock`

- 玩法身份：中期机具产线：车辆、采析机和重装拆防的主要出口。
- 摆放规则：放在基地外圈或主路旁，U 型开口朝向宽路，给大 footprint 单位留转身空间。
- 一眼读法：U 型开口、轨道和吊臂三件套必须同时出现；一眼读作机具出厂。
- 风险信号：耗电与前置让它是中期承诺；被打断会延迟车辆科技和第二采析机。
- 资产 ID：`building_assembly_dock_lowpoly`
- Blender 对象前缀：`DA_BLD_assembly_dock`
- 占地 / 高度：4×4 / 约 2.4
- 低模签名：u_dock_walls、gantry_arm、floor_tracks
- 必须可读部件：U 型出厂口、吊臂、车辆轨道
- Mesh 预算：目标 13，上限 20 个主要部件
- 建模 Brief：开放 U 型装配空间、两侧厚墙、底部双轨和偏置吊臂；开口必须明确指向车辆出厂方向。
- 原创禁区：不做坦克工厂/战争工厂的门脸复刻；不使用现实军工厂标识；不把营备舱直接放大
- 验收点：无前置安全失败；车辆/采析机出厂；重构许可解锁垒破车

### 中继柱 `relay_pylon`

- 玩法身份：扩张铆钉：延伸建造网络，让基地从主控周围推进到地图争夺点。
- 摆放规则：落在主控网络边缘、矿区外沿或狭口后方，形成可被攻击也可被防守的推进线。
- 一眼读法：细高信标和环形基座必须轻薄，不能读成防御塔或电厂。
- 风险信号：生命低、耗电小且位置外露；被切断后新施工失败，但既有建筑继续运行。
- 资产 ID：`building_relay_pylon_lowpoly`
- Blender 对象前缀：`DA_BLD_relay_pylon`
- 占地 / 高度：2×2 / 约 3.8
- 低模签名：thin_beacon、ring_base、projector_cross
- 必须可读部件：细高信标、网络光环、中继横梁
- Mesh 预算：目标 8，上限 12 个主要部件
- 建模 Brief：细高六边柱、低矮环形基座、顶部信号环和交叉导线；读作脆弱扩张网络节点。
- 原创禁区：不出现炮管或厚重装甲块；不做现实通讯塔复刻；不使用可识别阵营徽标
- 验收点：范围圈可见；断网禁止新施工；既有建筑继续运行

### 截流塔 `cutoff_tower`

- 玩法身份：区域拒止点：用固定火力争取反应时间，而不是替代机动部队。
- 摆放规则：放在矿线入口、狭口内侧或中继推进线末端，射程圈要覆盖敌方必经路。
- 一眼读法：短塔身、横向炮头和警戒环共同出现；必须明显区别于中继柱。
- 风险信号：低电时射速下降，重装单位可拆除；资料卡要提示它怕持续拆防。
- 资产 ID：`building_cutoff_tower_lowpoly`
- Blender 对象前缀：`DA_BLD_cutoff_tower`
- 占地 / 高度：2×2 / 约 3.0
- 低模签名：tower_shaft、turret_head、short_emitter_slot
- 必须可读部件：炮头、射程圈、低电射速提示
- Mesh 预算：目标 9，上限 14 个主要部件
- 建模 Brief：八边形低基座、短塔身、横向武器头和短发射槽；抽象为截流器，不写实成现实炮塔。
- 原创禁区：不复刻既有 RTS 光塔/哨戒炮/转管炮等标志性外形；不使用真实火炮炮架细节；不与中继柱共享细高信标轮廓
- 验收点：射程边界稳定；开火事件驱动 VFX；低电射速缩放

## 接入验收清单

- `building_core_hub_lowpoly` 已生成源文件 `art/source/buildings/building_core_hub_lowpoly.blend`、运行时文件 `src/client/assets/buildings/building_core_hub_lowpoly.glb` 和预览图 `art/reviews/buildings/building_core_hub_lowpoly.png`。
- `building_rectifier_lowpoly` 已生成源文件 `art/source/buildings/building_rectifier_lowpoly.blend`、运行时文件 `src/client/assets/buildings/building_rectifier_lowpoly.glb` 和预览图 `art/reviews/buildings/building_rectifier_lowpoly.png`。
- `building_power_array_lowpoly` 已生成源文件 `art/source/buildings/building_power_array_lowpoly.blend`、运行时文件 `src/client/assets/buildings/building_power_array_lowpoly.glb` 和预览图 `art/reviews/buildings/building_power_array_lowpoly.png`。
- `building_barracks_pod_lowpoly` 已生成源文件 `art/source/buildings/building_barracks_pod_lowpoly.blend`、运行时文件 `src/client/assets/buildings/building_barracks_pod_lowpoly.glb` 和预览图 `art/reviews/buildings/building_barracks_pod_lowpoly.png`。
- `building_assembly_dock_lowpoly` 已生成源文件 `art/source/buildings/building_assembly_dock_lowpoly.blend`、运行时文件 `src/client/assets/buildings/building_assembly_dock_lowpoly.glb` 和预览图 `art/reviews/buildings/building_assembly_dock_lowpoly.png`。
- `building_relay_pylon_lowpoly` 已生成源文件 `art/source/buildings/building_relay_pylon_lowpoly.blend`、运行时文件 `src/client/assets/buildings/building_relay_pylon_lowpoly.glb` 和预览图 `art/reviews/buildings/building_relay_pylon_lowpoly.png`。
- `building_cutoff_tower_lowpoly` 已生成源文件 `art/source/buildings/building_cutoff_tower_lowpoly.blend`、运行时文件 `src/client/assets/buildings/building_cutoff_tower_lowpoly.glb` 和预览图 `art/reviews/buildings/building_cutoff_tower_lowpoly.png`。
- `.blend/.glb` 对象命名必须以对应 `blenderObjectPrefix` 开头。
- GLB 文件名必须使用 `src/client/assets/buildings/{assetId}.glb`，根对象建议命名为 `{blenderObjectPrefix}_ROOT`。
- 替换运行时资产时必须沿用 `assetId`，不能新造一套与许可台账断开的 ID。
- 没有 GLB 文件时，`RuntimeGlbAssetLibrary` 必须保持 `missing-source → procedural-three fallback`，不得阻塞对局。
- 俯视常用战斗视角下，7 座建筑不依赖颜色也能区分。
- 每座建筑至少保留 `minimumDistinctParts` 个可读部件，但不得超过 `meshBudget.max`。
- 导入后使用 `?scenario=building-gallery` 检查手册、选中资料卡、功能叠加层和浏览器性能。
- 任何外部参考、纹理或生成式资产都必须进入 `src/content/licenses/licenses.json` 后才能候选演示。
