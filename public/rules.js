'use strict';

// Shared, read-only rule definitions used by the server and browser.
(function (root, factory) {
  const rules = factory();
  if (typeof module === 'object' && module.exports) module.exports = rules;
  else root.DungeonRules = rules;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const INITIAL_HP = 160, MAX_HP = 240, INITIAL_GOLD = 100;
  const ABILITIES = {
    blade: { name: '剣聖の刻印', description: '攻撃力+10。援護攻撃にも反映。' },
    iron: { name: '鋼鉄の加護', description: '戦闘の被ダメージ20%軽減。' },
    phoenix: { name: '不死鳥の魂', description: '探索中1回、護符がない状態で致死ダメージを受けると最大HPの40%で復活。' },
    sage: { name: '賢者の知恵', description: '援護による回復量+40%。' },
    fortune: { name: '黄金の眼', description: '財宝の獲得量+15%。欲望倍率と併用可能。' },
    calm: { name: '静心の印', description: '新たな欲望の増加量25%軽減（切り上げ）。' },
    shadow: { name: '影渡り', description: '罠の回廊の被ダメージ50%軽減。' },
    vitality: { name: '生命の祝福', description: '戦闘後にHPを18回復。逃走時は発動しない。' },
    guardian: { name: '守護の契約', description: '防御と援護を選択した際、戦闘の被ダメージをさらに20%軽減。' }
  };
  const SHOP = {
    potion: { name: '回復薬', price: 80, stock: 4, description: 'HPを55回復' },
    sword: { name: '武器強化', price: 150, stock: 2, description: '攻撃力+8（永続）' },
    ward: { name: '護符', price: 180, stock: 3, description: '致死ダメージを1回防ぐ' },
    tonic: { name: '生命の秘薬', price: 220, stock: 2, description: '最大HP+15、同量回復（上限240）' }
  };
  const ROOMS = {
    treasure: {
      name: '宝物庫', title: '黄金の宝箱', description: '秘密投票で財宝を奪い合う。監視は強奪と独占を阻止する。', options: [
        ['share','公平に分配'],['steal','こっそり強奪'],['all','独占する'],['guard','監視する']
      ], fallback: 'share'
    },
    battle: {
      name: '魔物の巣', title: '魔物との戦闘',
      description: '攻撃は28＋武器強化×8＋5階層ごとに1（能力補正あり）。防御は被害70%軽減。援護は攻撃力の50%で攻撃し、HP割合が低い味方を最大2人（自分を含む）各32回復、ソロは40回復、自分の被害25%軽減。強奪は財宝を得るが攻撃しない。',
      options: [['attack','攻撃'],['defend','防御'],['heal','援護'],['steal','戦闘中に強奪']], fallback: 'defend'
    },
    trap: {
      name: '罠の回廊', title: '罠の回廊', description: '慎重なら安全に少量獲得。突進は大量の財宝と被害リスク（欲望が高いほど危険）。',
      options: [['safe','慎重に進む'],['risk','財宝へ突進']], fallback: 'safe'
    },
    shop: {
      name: '闇商人', title: '闇商人', description: '同じ商品も別の商品もまとめて購入できる。在庫は各冒険者に個別に用意される。確定した買い物は全員の選択後に精算する。',
      options: [['skip','購入しない']], fallback: 'skip'
    },
    rest: {
      name: '休息所', title: '休息所', description: 'HPを55回復するか、欲望を30減らす。',
      options: [['heal','HP回復'],['clean','欲望を浄化']], fallback: 'heal'
    },
    altar: {
      name: '呪いの祭壇', title: '呪いの祭壇', description: 'HPを捧げて財宝を得るか、欲望を45減らす。捧げるHPは20＋階層÷2（切り捨て）。',
      options: [['offer','HPを捧げ財宝獲得'],['clean','欲望を浄化'],['skip','立ち去る']], fallback: 'skip'
    },
    shrine: {
      name: '古代の祠', title: '古代の祠', description: '祠の試練に挑み、戦闘能力を習得する。失敗時はHPを失う。習得済みの能力に再挑戦した場合は代わりにHPを15回復する。',
      options: [['iron','鋼鉄の加護（65% / 失敗時HP15減少）'],['blade','剣聖の刻印（55% / 失敗時HP20減少）'],['phoenix','不死鳥の魂（30% / 失敗時HP30減少）'],['skip','祠を去る']], fallback: 'skip'
    },
    archive: {
      name: '封印書庫', title: '封印書庫', description: '古書を解読して特殊能力を習得する。挑戦時に欲望が5増え、失敗するとさらに8増える。習得済みなら代わりに欲望を10浄化する。',
      options: [['sage','賢者の知恵（65%）'],['calm','静心の印（60%）'],['fortune','黄金の眼（40%）'],['skip','読まずに去る']], fallback: 'skip'
    },
    mirror: {
      name: '鏡映の間', title: '鏡映の間', description: '幻影との契約で特殊能力を得られる。失敗時はHPと欲望に代償が発生する。習得済みなら代わりにHPを15回復する。',
      options: [['shadow','影渡り（65% / 失敗時HP15・欲望+8）'],['vitality','生命の祝福（50% / 失敗時HP20・欲望+10）'],['guardian','守護の契約（45% / 失敗時HP20・欲望+12）'],['clean','幻影を拒み欲望を15浄化']], fallback: 'clean'
    },
    spring: {
      name: '霊泉', title: '星明かりの霊泉', description: '自身のHPを75回復する、欲望を35減らす、または泉の力を分け合い全探索者を20回復する。複数人が分け合うと効果が重なる。',
      options: [['heal','泉の水を飲む（HP+75）'],['share','仲間に祝福を分ける（全員HP+20）'],['clean','心を鎮める（欲望-35）']], fallback: 'heal'
    },
    lab: {
      name: '錬金工房', title: '忘れ去られた錬金工房', description: '80Gで最大HPを12増やし同量回復（上限240）。無料の薬草、または実験薬（60%でHP45回復、失敗時HP20減少）も選べる。',
      options: [['tonic','肉体強化（80G）'],['herb','薬草を使う（HP+25）'],['experiment','実験薬を試す（60%）']], fallback: 'herb'
    },
    vault: {
      name: '封鎖金庫', title: '崩れゆく封鎖金庫', description: '安全に残された財宝を回収するか、50%の確率で大きな報酬を狙う。失敗するとダメージを受ける。協力を選ぶと協力者が多いほど各自の報酬が増える。',
      options: [['safe','手前の財宝を拾う'],['risk','崩壊寸前の金庫を開く（50%）'],['team','仲間と協力して運び出す']], fallback: 'safe'
    }
  };
  const PHASES = {
    lobby: { title:'探検隊ロビー' },
    route: { title:'次の部屋を選ぶ', description:'多数決で進路を決定。同票は表示順で決まる。5階層ごとにボス戦。' },
    ...ROOMS,
    escape: { title:'帰還の決断', description:'脱出で財宝確定。続行すると次の階層へ。欲望100の続行は化身の攻撃を受ける。', options:[['go','探索を続ける'],['leave','脱出する']], fallback:'leave' },
    result: { title:'探索結果' }
  };
  const TRIALS = {
    shrine: { iron:{chance:65,hp:15}, blade:{chance:55,hp:20}, phoenix:{chance:30,hp:30} },
    archive: { sage:{chance:65,greed:8}, calm:{chance:60,greed:8}, fortune:{chance:40,greed:8} },
    mirror: { shadow:{chance:65,hp:15,greed:8}, vitality:{chance:50,hp:20,greed:10}, guardian:{chance:45,hp:20,greed:12} }
  };
  return { INITIAL_HP, MAX_HP, INITIAL_GOLD, ABILITIES, SHOP, ROOMS, PHASES, TRIALS };
});
