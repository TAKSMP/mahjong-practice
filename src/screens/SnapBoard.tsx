// 判断の時点の場の状況を見せる（レポートの各ケースをタップしたとき）

import { createPortal } from 'react-dom'
import { TileView } from '../components/Tile'
import { WIND_JP } from '../engine/game'
import type { Snap } from '../learn/snapshot'
import { snapSeatWind } from '../learn/snapshot'

const SEAT_JP = ['あなた', '下家', '対面', '上家']
const MELD_JP: Record<string, string> = { chi: 'チー', pon: 'ポン', minkan: 'カン', ankan: '暗カン', kakan: '加カン' }

export interface SnapMark {
  /** あなたが切った牌（種類）／鳴ける牌 */
  chosen?: number
  /** AI推奨の牌（種類） */
  best?: number
  /** 鳴きの場面：他家が切った牌 */
  callTile?: number
  /** 場面の見出し（「東1局 3打目」など） */
  label: string
}

const T = ({ v, ...rest }: { v: number; className?: string; sideways?: boolean; dim?: boolean }) => <TileView kind={v >> 1} red={(v & 1) === 1} {...rest} />

function River({ cells, riichiAt }: { cells: number[]; riichiAt: number }) {
  return (
    <div className="sn-river">
      {cells.map((c, i) => {
        const v = c >> 3
        return <T key={i} v={v} className="sn-t" sideways={i === riichiAt && (c & 2) !== 0} dim={(c & 4) !== 0} />
      })}
    </div>
  )
}

function Melds({ melds }: { melds: Snap['p'][number]['m'] }) {
  if (!melds.length) return null
  return (
    <div className="sn-melds">
      {melds.map((m, i) => (
        <span key={i} className="sn-meld" title={MELD_JP[m[0]]}>
          {m[1].map((v, j) => (
            <T key={j} v={v} className="sn-t" />
          ))}
        </span>
      ))}
    </div>
  )
}

function Seat({ sn, seat }: { sn: Snap; seat: number }) {
  const p = sn.p[seat]
  const wind = snapSeatWind(sn, seat)
  return (
    <div className={`sn-seat ${seat === 0 ? 'me' : ''}`}>
      <div className="sn-seat-head">
        <b>{SEAT_JP[seat]}</b>
        <span className="sn-wind">{WIND_JP[wind]}{wind === 0 ? '（親）' : ''}</span>
        <span className="sn-score">{p.s.toLocaleString()}点</span>
        {p.r >= 0 ? <span className="sn-riichi">リーチ</span> : null}
      </div>
      <River cells={p.c} riichiAt={p.r} />
      <Melds melds={p.m} />
    </div>
  )
}

export function SnapBoard({ sn, mark, onClose, onKifu }: { sn: Snap; mark: SnapMark; onClose: () => void; onKifu?: () => void }) {
  const kindName = (k: number) => <TileView kind={k} className="sn-t" />
  // 親の変形・切り抜きの影響を受けないよう、画面の最上位に描く
  return createPortal(
    <div className="sn-overlay" role="dialog" aria-label="その時の場の状況" onClick={(e) => { e.stopPropagation(); onClose() }}>
      <div className="sn-box" onClick={(e) => e.stopPropagation()}>
        <div className="sn-top">
          <b>{mark.label}</b>
          <span>{WIND_JP[sn.w]}場・{sn.h}本場{sn.k > 0 ? `・供託${sn.k}本` : ''}・残り{sn.left}枚</span>
          <span className="sn-dora">ドラ表示 {sn.di.map((v, i) => <T key={i} v={v} className="sn-t" />)}</span>
          {onKifu ? <button type="button" className="sn-kifu" onClick={onKifu}>📜 牌譜で前後を見る</button> : null}
          <button type="button" className="sn-close" onClick={onClose} aria-label="閉じる">×</button>
        </div>
        <div className="sn-body">
          <div className="sn-others">
            {[3, 2, 1].map((seat) => (
              <Seat key={seat} sn={sn} seat={seat} />
            ))}
          </div>
          <Seat sn={sn} seat={0} />
          <div className="sn-hand">
            <div className="sn-hand-tiles">
              {sn.hand.map((v, i) => (
                <T key={i} v={v} className={`sn-th ${mark.chosen === v >> 1 && mark.callTile === undefined ? 'sn-pick' : ''} ${mark.best === v >> 1 && mark.best !== mark.chosen ? 'sn-best' : ''}`} />
              ))}
              {sn.dr !== null ? (
                <span className="sn-draw">
                  <T v={sn.dr} className={`sn-th ${mark.chosen === sn.dr >> 1 && mark.callTile === undefined ? 'sn-pick' : ''} ${mark.best === sn.dr >> 1 && mark.best !== mark.chosen ? 'sn-best' : ''}`} />
                </span>
              ) : null}
            </div>
            <div className="sn-legend">
              {mark.callTile !== undefined ? <span>鳴ける牌：{kindName(mark.callTile)}</span> : null}
              {mark.callTile === undefined && mark.chosen !== undefined ? <span><i className="sn-dot pick" />あなたが切った牌</span> : null}
              {mark.callTile === undefined && mark.best !== undefined && mark.best !== mark.chosen ? <span><i className="sn-dot best" />AI推奨</span> : null}
              <span>暗い牌＝鳴かれた牌／横向き＝リーチ宣言牌</span>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
