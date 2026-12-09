// リアルタイム麻雀コーチ：学習ルールの型
// 判定は「プレイヤーが見える情報（CoachView）」だけを受け取る。対局エンジンや画面からは独立させる。

import type { Kind, Tile } from '../engine/tiles'

/** 学習カテゴリー（仕様書の28分類） */
export type CoachCategory =
  | '牌効率'
  | '5ブロック理論'
  | '孤立牌の価値'
  | '複合ターツ・複合形'
  | 'リャンカン形・四連形・中ぶくれ形'
  | '一向聴の形'
  | 'ターツ選択'
  | '受け入れ枚数'
  | '多面張・ノベタン・亜両面'
  | '手役・打点'
  | '七対子・対々和'
  | '鳴き判断'
  | 'リーチ・ダマテン判断'
  | 'フリテン'
  | 'スジ・裏スジ・またぎスジ・間四軒'
  | '壁・ノーチャンス・ワンチャンス'
  | '現物・安全牌'
  | '危険牌'
  | '捨て牌読み'
  | '手出し・ツモ切り'
  | '押し引き'
  | 'ベタオリ'
  | '残りスジ'
  | '単騎待ちの選択'
  | 'ドラの活用'
  | '点数計算・符計算'
  | '順位戦略'
  | 'オーラスの逆転条件'

/** 判定するタイミング（仕様書 2.） */
export type CoachTiming =
  | 'deal' // 配牌完了時・局開始
  | 'draw' // 自分のツモ時
  | 'select' // 自分が牌を選択した時
  | 'discard' // 自分が打牌した時
  | 'otherDiscard' // 他家の打牌時
  | 'callChance' // チー・ポン・カンが可能になった時
  | 'otherCall' // 他家が副露した時
  | 'tenpai' // 自分がテンパイした時
  | 'otherRiichi' // 他家がリーチした時
  | 'doraUp' // ドラが増えた時
  | 'win' // 和了時
  | 'draw-game' // 流局時
  | 'roundEnd' // 局終了時
  | 'allLast' // オーラス開始時
  | 'gameEnd' // 対局終了時
  | 'manual' // 学習ボタンから任意に確認

/**
 * 情報の確かさ。
 * rule = ルールで確定（例：フリテン、役の有無）
 * calc = 牌効率の計算結果（例：シャンテン数、受け入れ枚数）
 * heuristic = 経験則に基づく推定（例：スジの安全度、ブロックの選び方）。断定しない
 */
export type Basis = 'rule' | 'calc' | 'heuristic'

export interface CoachLine {
  text: string
  basis: Basis
}

/** 強調表示の色（仕様書 4.）。色だけでなく枠線・アイコンでも区別する */
export type HighlightRole = 'safe' | 'recommend' | 'suji' | 'danger' | 'shape' | 'dora'

export interface Highlight {
  role: HighlightRole
  /** 手牌か河か */
  where: 'hand' | 'river'
  /** 種類で指定（手牌の同じ種類はすべて） */
  kinds?: Kind[]
  /** 牌の id で指定 */
  tiles?: Tile[]
}

/** 学習記録に使う、この場面での判断の評価 */
export type Assessment = 'good' | 'acceptable' | 'mistake' | 'info'

/** ルールが該当したときの結果（ポップアップ1枚分） */
export interface CoachMatch {
  ruleId: string
  category: CoachCategory
  title: string
  /** 重要度 1〜5（大きいほど優先） */
  importance: number
  /** なぜ今この局面が該当するのか */
  reason: CoachLine
  /** 実際の牌を使った解説 */
  explain: CoachLine[]
  /** 推奨される打牌や行動 */
  recommend?: CoachLine
  /** 推奨する理由 */
  why?: CoachLine[]
  /** 他の選択肢との比較 */
  compare?: CoachLine[]
  /** 受け入れ枚数や想定打点 */
  numbers?: CoachLine[]
  /** 注意点・例外 */
  caution?: CoachLine[]
  highlights: Highlight[]
  assess: Assessment
  /** 同じ内容の連続表示を防ぐためのキー（同じキーは続けて出さない） */
  dedupeKey: string
  /** 学習パターン一覧の該当 ID（MJ-01-001 など） */
  catalogIds: string[]
  /** 記録だけしてポップアップは出さない */
  silent?: boolean
}

export interface CoachRule {
  id: string
  category: CoachCategory
  /** 1 = 初心者向け / 2 = 中級 / 3 = 上級 */
  difficulty: 1 | 2 | 3
  /** 重要度 1〜5 */
  importance: number
  timings: CoachTiming[]
  /** 発動条件（人が読む説明） */
  condition: string
  /** 例外条件（人が読む説明） */
  exceptions: string
  /** 同じルールを再表示するまでに空ける自分の打牌回数 */
  cooldown: number
  /** このルールが判定する学習パターン一覧の ID */
  catalogIds: string[]
  /** 判定。該当しなければ null */
  detect: (ctx: import('./view').CoachContext) => CoachMatch | CoachMatch[] | null
}
