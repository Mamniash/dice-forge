/** Generate a random number in range `min` to `max` */
export function random(min: number, max: number) {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return buffer[0] / 0x100000000 * (max - min) + min;
}
