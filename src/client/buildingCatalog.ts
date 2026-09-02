import { definitions, weapons } from "../simulation/content";
import { TICKS_PER_SECOND, type DefinitionId, type Entity } from "../simulation/types";

export type BuildingCatalogId = Extract<
  DefinitionId,
  "core_hub" | "rectifier" | "power_array" | "barracks_pod" | "assembly_dock" | "watch_spire" | "tech_foundry" | "relay_pylon" | "cutoff_tower" | "flak_tower" | "missile_tower"
>;

export type BuildingCatalogEntry = {
  id: BuildingCatalogId;
  role: string;
  loop: string;
  icon: string;
  stage: "M1" | "M2" | "M2-M3" | "M3-Demo";
  milestone: string;
  decision: string;
  timing: string;
  silhouette: string;
  clarity: {
    battlefieldRole: string;
    placementRule: string;
    instantRead: string;
    riskTell: string;
  };
  counterplay: string;
  uiCues: string[];
  acceptance: string[];
};

export type BuildingHandbookEntry = BuildingCatalogEntry & {
  label: string;
  costLabel: string;
  buildTimeLabel: string;
  footprintLabel: string;
  powerLabel: string;
  prerequisites: string[];
  produces: string[];
  unlocks: string[];
  weaponRangeLabel?: string;
  scoutingTell: string;
};

export const buildingCatalogOrder = [
  "core_hub",
  "rectifier",
  "power_array",
  "barracks_pod",
  "assembly_dock",
  "watch_spire",
  "tech_foundry",
  "relay_pylon",
  "cutoff_tower",
  "flak_tower",
  "missile_tower",
] as const satisfies readonly BuildingCatalogId[];

export const buildingCatalog: Record<BuildingCatalogId, BuildingCatalogEntry> = {
  core_hub: {
    id: "core_hub",
    role: "核心 / 施工",
    loop: "胜负目标",
    icon: "hub",
    stage: "M1",
    milestone: "M1：基地锚点与胜负核心",
    decision: "保护唯一主控，并围绕它铺开第一圈基地。",
    timing: "开局已拥有；前 2 分钟围绕它铺电力、经济和第一产线。",
    silhouette: "高核心、四向支架、阵营色核心光。",
    clarity: {
      battlefieldRole: "基地心脏、施工网络源和胜负目标；不是普通生产楼。",
      placementRule: "出生点中心，周围预留十字形道路，让采集、施工和防御都能围绕它展开。",
      instantRead: "从远景先看最高的竖向核心，再看四向支架；它必须比其他建筑更高、更像控制节点。",
      riskTell: "生命下降或被集火时应成为最高优先级警报，因为失守直接判负。",
    },
    counterplay: "敌方摧毁它即可结束对局；必须让它在远景中最醒目。",
    uiCues: ["胜负核心", "施工入口", "网络源"],
    acceptance: ["开局可见", "摧毁判负", "选中显示建造网络"],
  },
  power_array: {
    id: "power_array",
    role: "供电",
    loop: "节奏补点",
    icon: "power",
    stage: "M2",
    milestone: "M2：经济与电力闭环",
    decision: "用短期资源投入换生产、升级和防御塔效率恢复。",
    timing: "电力接近红线或准备补产线/防御塔前优先建造。",
    silhouette: "展开板面、斜撑框架、低亮导线。",
    clarity: {
      battlefieldRole: "节奏保险丝：保证产线、防御和升级不因低电进入降效。",
      placementRule: "放在主基地内圈或安全侧翼，靠近主控但不要堵住出厂口和采集动线。",
      instantRead: "俯视时优先读三片展开板面和中央能量柱，不能读成兵营或车厂。",
      riskTell: "电力不足时卡片、范围场和耗电建筑共同提示低电，玩家能立刻判断需要补电。",
    },
    counterplay: "低电会拖慢节奏，但不让采集和移动死锁。",
    uiCues: ["供电设施", "低电恢复", "效率读数"],
    acceptance: ["HUD 供需联动", "低电警报", "恢复后效率回满"],
  },
  rectifier: {
    id: "rectifier",
    role: "经济",
    loop: "采析卸载",
    icon: "rectifier",
    stage: "M2",
    milestone: "M2：经济与电力闭环",
    decision: "决定采析机卸载距离和第二矿区的真实收入效率。",
    timing: "第一台采析机路线过长，或准备争夺第二矿线时建造。",
    silhouette: "双罐体、横向管线、卸载坡道。",
    clarity: {
      battlefieldRole: "经济接入口：缩短采析机往返，把地图资源变成可用余额。",
      placementRule: "贴近相壤矿线但留出卸载坡道，第二座通常落在扩张矿区边缘。",
      instantRead: "从远景读两个储罐和一条横向管线；卸载坡道必须朝向采集路线。",
      riskTell: "被骚扰时收入下降最明显，警报应引导玩家保护矿线和卸载口。",
    },
    counterplay: "压制整流站会切断该矿线入账。",
    uiCues: ["卸载点", "扩张收入", "采集动线"],
    acceptance: ["采集入账守恒", "死亡后不再卸载", "卸载动线清楚"],
  },
  barracks_pod: {
    id: "barracks_pod",
    role: "人员生产",
    loop: "早期防线",
    icon: "barracks",
    stage: "M2",
    milestone: "M2：经济与电力闭环",
    decision: "先用早期兵力守住矿线，还是更快攀装配坞。",
    timing: "开局防守压力出现前完成，保证能补锚枪班守矿线。",
    silhouette: "分段长舱、侧门、队列灯条。",
    clarity: {
      battlefieldRole: "早期人员产线：把经济转换成守矿、侦察和反重型窗口。",
      placementRule: "靠近主控外侧道路，门朝向前线或矿线，避免士兵出厂被建筑夹住。",
      instantRead: "长条分段舱体和侧门是第一识别点；尺寸要明显小于装配坞。",
      riskTell: "队列灯条和集结线中断时，玩家应知道早期补兵能力被压制。",
    },
    counterplay: "被压制会削弱早期反重型窗口。",
    uiCues: ["人员产线", "独立队列", "集结点"],
    acceptance: ["锚枪班可生产", "取消退款", "集结点出厂有效"],
  },
  assembly_dock: {
    id: "assembly_dock",
    role: "装配生产",
    loop: "车辆科技",
    icon: "dock",
    stage: "M2-M3",
    milestone: "M2–M3：中期科技与机动",
    decision: "转入车辆、补采析机，或研究重构许可解锁重装。",
    timing: "营备舱稳定后进入中期；资源允许时用它补采析机或转车辆。",
    silhouette: "开口 U 型坞、吊臂、底部轨道。",
    clarity: {
      battlefieldRole: "中期机具产线：车辆、采析机和重装拆防的主要出口。",
      placementRule: "放在基地外圈或主路旁，U 型开口朝向宽路，给大 footprint 单位留转身空间。",
      instantRead: "U 型开口、轨道和吊臂三件套必须同时出现；一眼读作机具出厂。",
      riskTell: "耗电与前置让它是中期承诺；被打断会延迟车辆科技和第二采析机。",
    },
    counterplay: "前置和耗电使它成为中期节奏承诺。",
    uiCues: ["机具产线", "科技前置", "出口方向"],
    acceptance: ["无前置安全失败", "车辆/采析机出厂", "重构许可解锁垒破车"],
  },
  watch_spire: {
    id: "watch_spire",
    role: "雷达 / 指挥",
    loop: "侦察预警",
    icon: "radar",
    stage: "M2-M3",
    milestone: "M2–M3：视野与预警",
    decision: "用资源和电力换更远视野、敌袭预警和高级科技门槛。",
    timing: "装配坞前后建造，准备读懂敌方出兵方向并攀科技。",
    silhouette: "扇形接收面、三脚基座、脉冲灯。",
    clarity: {
      battlefieldRole: "指挥预警节点：扩大视野并作为高级科技前置。",
      placementRule: "放在基地后排或高价值矿线旁，避免堵住车辆出口。",
      instantRead: "扇形接收面和脉冲灯要明显区别于中继柱与防御塔。",
      riskTell: "被摧毁会让高级科技链失去前置，视野和预警能力下降。",
    },
    counterplay: "骚扰它可以压低玩家对来袭波次的提前量。",
    uiCues: ["雷达视野", "敌袭预警", "高级步兵解锁", "科技前置"],
    acceptance: ["视野更远", "作为构型所前置", "侧栏显示指挥类别"],
  },
  tech_foundry: {
    id: "tech_foundry",
    role: "高级科技",
    loop: "重装解锁",
    icon: "tech",
    stage: "M3-Demo",
    milestone: "M3：高级单位与拆建筑窗口",
    decision: "投入中期资源和电力，解锁重装拆防路线。",
    timing: "经济稳定、装配坞在线、准备打第一波决定性进攻前建造。",
    silhouette: "四角反应炉、中央构型台、悬臂环。",
    clarity: {
      battlefieldRole: "高级科技锚点：让车厂从轻中型转向重型攻城。",
      placementRule: "放在基地内圈，被电力和部队保护；不要前置暴露。",
      instantRead: "中央构型台和悬臂环必须读作科技设施，不像电厂或车厂。",
      riskTell: "高耗电且昂贵；低电或被摧毁会拖慢重装节奏。",
    },
    counterplay: "抢在重装成型前压制它，能延缓反建筑单位登场。",
    uiCues: ["高级科技", "解锁重装", "高耗电"],
    acceptance: ["构型所前置有效", "垒破车锁定原因清楚", "低电提示明显"],
  },
  relay_pylon: {
    id: "relay_pylon",
    role: "扩张网络",
    loop: "外延建造",
    icon: "relay",
    stage: "M2-M3",
    milestone: "M2–M3：扩张网络与前线推进",
    decision: "用脆弱节点把基地边界推向资源点或狭口。",
    timing: "想把建筑铺到矿区、路口或前线阵地，但主控网络够不到时建造。",
    silhouette: "细高信标、环形基座、投射光环。",
    clarity: {
      battlefieldRole: "扩张铆钉：延伸建造网络，让基地从主控周围推进到地图争夺点。",
      placementRule: "落在主控网络边缘、矿区外沿或狭口后方，形成可被攻击也可被防守的推进线。",
      instantRead: "细高信标和环形基座必须轻薄，不能读成防御塔或电厂。",
      riskTell: "生命低、耗电小且位置外露；被切断后新施工失败，但既有建筑继续运行。",
    },
    counterplay: "敌方可侦察并切断推进线；断网只禁止新施工。",
    uiCues: ["网络节点", "推进线", "脆弱扩张"],
    acceptance: ["范围圈可见", "断网禁止新施工", "既有建筑继续运行"],
  },
  cutoff_tower: {
    id: "cutoff_tower",
    role: "防御",
    loop: "矿区/狭口",
    icon: "tower",
    stage: "M3-Demo",
    milestone: "M3：防御与 Demo 观察点",
    decision: "用固定防御守矿区或狭口，牺牲机动军力投入。",
    timing: "矿线被骚扰、路口需要拖时间，或低机动部队来不及回防时建造。",
    silhouette: "武器塔身、可朝向炮头、地面警戒环。",
    clarity: {
      battlefieldRole: "区域拒止点：用固定火力争取反应时间，而不是替代机动部队。",
      placementRule: "放在矿线入口、狭口内侧或中继推进线末端，射程圈要覆盖敌方必经路。",
      instantRead: "短塔身、横向炮头和警戒环共同出现；必须明显区别于中继柱。",
      riskTell: "低电时射速下降，重装单位可拆除；资料卡要提示它怕持续拆防。",
    },
    counterplay: "可被重装拆除；低电时射速下降。",
    uiCues: ["防御武器", "射程圈", "低电射速"],
    acceptance: ["射程边界稳定", "开火事件驱动 VFX", "低电射速缩放"],
  },
  flak_tower: {
    id: "flak_tower",
    role: "防空",
    loop: "空域拒止",
    icon: "tower",
    stage: "M2-M3",
    milestone: "M2–M3：防空与空域控制",
    decision: "用专门防空火力封锁低空航线，保护矿线和产线。",
    timing: "望标塔完成后建造，发现敌方战机或准备争夺空域时优先部署。",
    silhouette: "双联拦截炮头 + 低矮塔身 + 空域警戒环。",
    clarity: {
      battlefieldRole: "专门防空节点：只打空中目标，单位成本低但对地面部队威胁有限。",
      placementRule: "放在基地核心、矿线和产线之间，覆盖空军可能切入的航线。",
      instantRead: "双联炮头和向上发射槽明显区别于地面截流塔，远景也能读出防空职责。",
      riskTell: "没有空中目标时价值有限，容易被地面重装绕开。",
    },
    counterplay: "用地面部队拆塔，或绕开防空覆盖区进行突袭。",
    uiCues: ["防空专用", "只打空军", "射程圈"],
    acceptance: ["能锁定空军", "不能攻击地面", "低电时射速下降"],
  },
  missile_tower: {
    id: "missile_tower",
    role: "综合防御",
    loop: "远程拦截",
    icon: "tower",
    stage: "M3-Demo",
    milestone: "M3：综合防区",
    decision: "用高耗电和高成本换取同时覆盖地面与空中的远程火力。",
    timing: "构型所完成后作为基地关键点防守，不适合开局铺满。",
    silhouette: "高位导弹舱 + 旋转基座 + 追迹灯带。",
    clarity: {
      battlefieldRole: "综合防区核心：同时威胁地面和空中单位，但射速较慢。",
      placementRule: "放在主控或科技区后方，覆盖关键入口而不是单独顶在前线。",
      instantRead: "高位导弹舱和追迹灯带区别于专用防空塔，远景也能读出综合防区职责。",
      riskTell: "高耗电会拖慢整个基地，断电时必须及时补发电阵列。",
    },
    counterplay: "用重装拆防或集中火力快速击毁，逼迫玩家承担高耗电风险。",
    uiCues: ["地空双用", "高耗电", "远程拦截"],
    acceptance: ["能攻击地面", "能攻击空军", "科技前置清楚"],
  },
};

const buildingCatalogIds = new Set<DefinitionId>(buildingCatalogOrder);

export function isBuildingCatalogId(defId: Entity["defId"]): defId is BuildingCatalogId {
  return defId !== "silt_vein" && buildingCatalogIds.has(defId);
}

export function buildingCatalogFor(defId: Entity["defId"]): BuildingCatalogEntry | undefined {
  return isBuildingCatalogId(defId) ? buildingCatalog[defId] : undefined;
}

export function buildingHandbookFor(id: BuildingCatalogId): BuildingHandbookEntry {
  const entry = buildingCatalog[id];
  const def = definitions[id];
  const prerequisites = (def.prerequisites ?? []).map((prereqId) => definitions[prereqId].label);
  const produces = (def.canProduce ?? []).map((produceId) => definitions[produceId].label);
  const unlocks = Object.values(definitions)
    .filter((candidate) => candidate.prerequisites?.includes(id))
    .map((candidate) => candidate.label);

  return {
    ...entry,
    label: def.label,
    costLabel: def.cost === 0 ? "开局核心" : `${def.cost} 相壤`,
    buildTimeLabel: def.buildTicks === 0 ? "开局已完成" : `${Math.round(def.buildTicks / TICKS_PER_SECOND)} 秒`,
    footprintLabel: `${def.footprint}×${def.footprint}`,
    powerLabel: describePower(def),
    prerequisites: prerequisites.length > 0 ? prerequisites : ["无前置"],
    produces: produces.length > 0 ? produces : ["不直接生产单位"],
    unlocks: unlocks.length > 0 ? unlocks : ["不作为当前科技前置"],
    weaponRangeLabel: def.weaponId ? `射程 ${weapons[def.weaponId].range}` : undefined,
    scoutingTell: `${entry.silhouette}；战场提示：${entry.uiCues.join(" / ")}。`,
  };
}

export function buildingHandbookEntries() {
  return buildingCatalogOrder.map((id) => buildingHandbookFor(id));
}

export function buildingStageSummaryRows() {
  return buildingCatalogOrder.map((id) => ({
    id,
    label: definitions[id].label,
    stage: buildingCatalog[id].stage,
    milestone: buildingCatalog[id].milestone,
    decision: buildingCatalog[id].decision,
    timing: buildingCatalog[id].timing,
  }));
}

function describePower(def: (typeof definitions)[BuildingCatalogId]) {
  if (def.powerSupply) return `供电 +${def.powerSupply}`;
  if (def.powerDemand) return `耗电 -${def.powerDemand}`;
  return "电力 0";
}
