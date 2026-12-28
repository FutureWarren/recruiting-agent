// What the Chrome Web Store edition may never do, whatever an older version
// saved in storage or a page asks for. The person always submits an
// application themselves.
//
// The packaging scripts write these flags into staging-config.js. A checkout
// or an older generated file without them keeps the internal (full) edition's
// behavior; the store edition ('apply') is always restricted.
import * as config from './staging-config.js'

export const STORE_EDITION = config.ORBIT_EDITION === 'apply'
// Autopilot clicking an employer's final Submit button for the person.
export const AUTOMATIC_SUBMIT_ALLOWED = !STORE_EDITION && config.ORBIT_ALLOW_AUTOMATIC_SUBMIT !== false
// Clicking Submit on one application only after the person checked that
// application in Orbit and chose Confirm and submit for it. Never on its own,
// never for a whole list at once.
export const CONFIRMED_SUBMIT_ALLOWED = true
// Ticking a required "I agree to the terms" box for the person.
// In builds that allow it, the website's package has it on unless the person
// turns it off: Orbit does every step up to Submit. The Chrome Web Store upload
// (ORBIT_AGREE_BY_DEFAULT = false) has it off until the person reads what Orbit
// would agree to and turns it on.
export const AUTO_CONSENT_ALLOWED = STORE_EDITION ? config.ORBIT_ALLOW_AUTO_CONSENT === true : config.ORBIT_ALLOW_AUTO_CONSENT !== false
const ON_UNLESS_TURNED_OFF = config.ORBIT_AGREE_BY_DEFAULT !== false
export const agreesByDefault = saved => AUTO_CONSENT_ALLOWED && (ON_UNLESS_TURNED_OFF ? saved !== false : saved === true)
// Consent only to the employer processing the application or demographic
// survey answers, when the person turns it on. Allowed in every edition: it
// never agrees to terms or states that information is true.
export const DATA_CONSENT_ALLOWED = true
