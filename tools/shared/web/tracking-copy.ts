/**
 * The words about how far a submission has got, shared by Nova and Aurora: the progress strip's step
 * labels and the receipt's titles. Nova's client modules embed them with `JSON.stringify`. It is for
 * Aurora's React code too, so like its neighbours it imports nothing from npm.
 */

/** The steps of each public kind of submission, in order. A correction's steps are those of the review of a change to an archived list. */
export const STEP_LABELS = {
  vod: ['已送出', '審核中', '已通過', '已收錄'],
  correction: ['已送出', '修正審核中', '修正已通過'],
  vtuber: ['已送出', '審核中', '已通過'],
} as const;

/** The receipt's heading, by what was just sent. */
export const RECEIPT_TITLES = {
  new: '已送出，等待審核',
  resubmitted: '已重新送出，等待審核',
  correction: '修正已送出，等待審核',
} as const;
