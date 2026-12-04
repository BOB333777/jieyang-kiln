/** 资产清单：路径只在这里出现，玩法代码只认 id。 */
export type AssetId =
  | 'studio.room'
  | 'clay.albedo'
  | 'body.clay'
  | 'outfit.tshirt'
  | 'outfit.shirt'
  | 'outfit.hoodie'
  | 'outfit.dress'
  | 'outfit.jeans'
  | 'outfit.shorts'
  | 'outfit.skirt'
  | 'outfit.shoes'
  | 'outfit.boots'
  | 'outfit.jacket'
  | 'outfit.trenchcoat'
  | 'outfit.hair.short02'
  | 'outfit.hair.short04'
  | 'outfit.hair.bob01'
  | 'outfit.hair.bob02'
  | 'outfit.hair.afro01'
  | 'outfit.hair.braid01'
  | 'outfit.hair.long01'
  | 'outfit.hair.ponytail01'

export interface AssetEntry {
  readonly id: AssetId
  readonly url: string
  readonly license: string
  readonly source: string
}

export const assets: Record<AssetId, AssetEntry> = {
  'studio.room': {
    id: 'studio.room',
    url: 'assets/studio/basement-workshop.glb',
    license: 'CC0',
    source: 'https://grab3d.com/models/tools/basement-workshop/',
  },
  // 人物基础网格：kblood/CharacterCreator 的 MakeHuman CC0 导出，再用 tools/build-body.mjs 裁掉贴图、
  // 五官小件与用不到的 morph（裁剪后 3.0 MB / gzip 711 KB，18 个 morph、53 根骨、带 UV；
  // 全身身高 morph 不给滑杆用，已裁掉——部位高矮由运行时按骨骼权重生成）。
  // morph 必须存成稠密 accessor：源文件里的稀疏 morph 经 gltf-transform 写回会整条丢值，
  // 表现就是「滑杆拖了没反应」（src/assets/body.test.ts 守着这条）。
  // 许可依据该仓库 LICENSE-NOTES.md：output/ 下 GLB 与 joints 侧车为 CC0-1.0，GPL 只覆盖代码，不取代码。
  'body.clay': {
    id: 'body.clay',
    url: 'assets/body/clay-body.glb',
    license: 'CC0-1.0',
    source: 'https://github.com/kblood/CharacterCreator/blob/852e48f316b90a0937234886630e4fb4cdfd1f78/output/base_body.glb',
  },
  // 湿泥表面贴图：Poly Haven「clay_plaster」原图 1K 缩到 512，只取漫反射（18 KB）
  'clay.albedo': {
    id: 'clay.albedo',
    url: 'assets/clay/wet-clay-albedo.jpg',
    license: 'CC0',
    source: 'https://polyhaven.com/a/clay_plaster',
  },
  // 衣服：kblood/CharacterCreator 的 output/clothing_*.glb（CC0-1.0，依据该仓库 LICENSE-NOTES.md：
  // Garment GLB 全部 CC0，GPL 只覆盖代码，不取代码）。这些网格本来就是 MakeHuman 系统资产
  // （male_casualsuit0x / female_elegantsuit01 / shoes01 · shoes03）在 MakeHuman 骨架上的蒙皮网格，
  // 骨骼与人物逐一同名（53 根），顶点在同一模型空间，所以能直接绑同一骨架、跟着姿势与滑杆走。
  // 上游是按槽位分件的（top / bottom / shoes / outerwear），所以这里也按「件」登记，
  // 由 outfit.json 的 outfits 把若干件拼成一套全身造型。
  // 用 tools/build-outfit.mjs 裁过：只留与人物滑杆同名的原生 morph（源文件 92 条，裁到 4～9 条），
  // 去掉 _CCZONE 这类源工程标记。裁完 96～455 KB，单件都在 500 KB 预算内。
  // gen_* 那批运行时生成的形变不在 GLB 里，由 parts.generatedMorphsFor() 对衣服几何现算。
  'outfit.tshirt': {
    id: 'outfit.tshirt',
    url: 'assets/outfit/tshirt.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/clothing_tshirt.glb',
  },
  'outfit.shirt': {
    id: 'outfit.shirt',
    url: 'assets/outfit/shirt.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/clothing_shirt.glb',
  },
  'outfit.hoodie': {
    id: 'outfit.hoodie',
    url: 'assets/outfit/hoodie.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/clothing_hoodie.glb',
  },
  'outfit.dress': {
    id: 'outfit.dress',
    url: 'assets/outfit/dress.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/clothing_dress.glb',
  },
  'outfit.jeans': {
    id: 'outfit.jeans',
    url: 'assets/outfit/jeans.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/clothing_jeans.glb',
  },
  'outfit.shorts': {
    id: 'outfit.shorts',
    url: 'assets/outfit/shorts.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/clothing_shorts.glb',
  },
  'outfit.skirt': {
    id: 'outfit.skirt',
    url: 'assets/outfit/skirt.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/clothing_skirt.glb',
  },
  'outfit.shoes': {
    id: 'outfit.shoes',
    url: 'assets/outfit/shoes.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/clothing_shoes.glb',
  },
  'outfit.boots': {
    id: 'outfit.boots',
    url: 'assets/outfit/boots.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/clothing_boots.glb',
  },
  'outfit.jacket': {
    id: 'outfit.jacket',
    url: 'assets/outfit/jacket.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/clothing_jacket.glb',
  },
  'outfit.trenchcoat': {
    id: 'outfit.trenchcoat',
    url: 'assets/outfit/trenchcoat.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/clothing_trenchcoat.glb',
  },
  // 发型：同一仓库的 hair_*.glb，同样 53 骨逐一同名。泥胎阶段同色，UV 留给 #31 上釉。
  'outfit.hair.short02': {
    id: 'outfit.hair.short02',
    url: 'assets/hair/short02.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/hair_short02.glb',
  },
  'outfit.hair.short04': {
    id: 'outfit.hair.short04',
    url: 'assets/hair/short04.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/hair_short04.glb',
  },
  'outfit.hair.bob01': {
    id: 'outfit.hair.bob01',
    url: 'assets/hair/bob01.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/hair_bob01.glb',
  },
  'outfit.hair.bob02': {
    id: 'outfit.hair.bob02',
    url: 'assets/hair/bob02.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/hair_bob02.glb',
  },
  'outfit.hair.afro01': {
    id: 'outfit.hair.afro01',
    url: 'assets/hair/afro01.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/hair_afro01.glb',
  },
  'outfit.hair.braid01': {
    id: 'outfit.hair.braid01',
    url: 'assets/hair/braid01.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/hair_braid01.glb',
  },
  'outfit.hair.long01': {
    id: 'outfit.hair.long01',
    url: 'assets/hair/long01.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/hair_long01.glb',
  },
  'outfit.hair.ponytail01': {
    id: 'outfit.hair.ponytail01',
    url: 'assets/hair/ponytail01.glb',
    license: 'CC0-1.0',
    source: 'kblood/CharacterCreator output/hair_ponytail01.glb',
  },
}

export function assetId(id: AssetId): AssetEntry {
  const entry = assets[id]
  if (!entry) throw new Error(`未注册的资产：${id}`)
  return entry
}
