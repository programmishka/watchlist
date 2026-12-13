/** Injectable server clock (TASK-050). Read once per operation; never the browser's time. */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();
