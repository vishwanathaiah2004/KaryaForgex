/** DEBUG_VOICE only: the last agent config sent to Hey Koala, already redacted (no call tokens, no webhook secret). */
let last: unknown = null;
export const setLastConfig = (c: unknown) => {
  last = c;
};
export const getLastConfig = () => last;
