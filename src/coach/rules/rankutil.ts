import type { CoachView } from '../view'
/** 局の番号（0〜3）：最初の親から数えた、今の親の位置 */
export const kyokuIndexOf = (v: CoachView) => (v.dealerSeat - v.startDealer + 4) % 4
