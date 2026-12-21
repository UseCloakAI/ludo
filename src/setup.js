/* Which controller is this, and what are its buttons called? (The set-up screens are in shells/pair.js.) */
export function kindOf(id = '') {
  id = id.toLowerCase();
  if ((/054c/.test(id) && /(0ce6|0df2)/.test(id)) || /dualsense/.test(id)) return 'dualsense';
  if (/xbox|xinput|045e/.test(id)) return 'xbox';
  if (/054c/.test(id) || /dualshock|wireless controller/.test(id)) return 'dualshock';
  return 'generic';
}
// the button held for Ludo's quick menu in a game (standard button 8), by what it's called on that controller
export const quickBtn = (k) => ({ dualsense: 'Create', dualshock: 'Share', xbox: 'View' }[k] || 'Select / View');
export const padName = (k) => ({ dualsense: 'DualSense', dualshock: 'DualShock 4', xbox: 'Xbox controller' }[k] || 'Controller');
