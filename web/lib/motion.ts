/** ค่าสปริงกลางของแอป: ปกติไม่เด้ง ใช้แรงเด้งเฉพาะท่าทางที่มีโมเมนตัม */
export const spring = { type: 'spring', bounce: 0, duration: 0.35 } as const;
export const flickSpring = { type: 'spring', bounce: 0.18, duration: 0.35 } as const;

/** คาดตำแหน่งที่การปัดจะไปหยุด จากความเร็วตอนปล่อย (px/s) */
export const project = (velocity: number, deceleration = 0.998) =>
  ((velocity / 1000) * deceleration) / (1 - deceleration);
