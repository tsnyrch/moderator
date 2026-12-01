/** Reject accidental public-port configuration before API/dashboard dependencies start. */
const ports = ['HOST_UI_PORT', 'HOST_API_PORT'].map((name) => {
  const value = Number(process.env[name]);
  if (!Number.isInteger(value) || value < 19100 || value > 19199) {
    throw new Error(`${name} must be an integer in 19100–19199`);
  }
  return value;
});
if (new Set(ports).size !== ports.length) throw new Error('UI and API ports must be distinct');
console.info('Localhost port configuration validated');
