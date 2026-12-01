// خوادم TURN المجانية (عشان الصوت يشتغل على داتا الموبايل مش بس الواي فاي).
// بنستخدم اتنين مع بعض: ExpressTURN (حصة كبيرة) و Metered (احتياطي). المتصفح بيجرّبهم كلهم ويستخدم اللي يشتغل.
// لو غيّرت الـ credentials من لوحة التحكم، بدّل القيم تحت.
const EU = '000000002111499385', EP = 'jmALcS9bqHA+kBqLrptV6iQPBD4=';   // ExpressTURN
const MU = '6d0608e1a1e2795ef8e00837', MP = 'PmYr2TTA5QH+AuEH';          // Metered
export const TURN = { iceServers: [
  { urls: 'stun:stun.relay.metered.ca:80' },
  { urls: ['turn:free.expressturn.com:3478', 'turn:free.expressturn.com:3478?transport=tcp'], username: EU, credential: EP },
  { urls: ['turn:global.relay.metered.ca:80', 'turn:global.relay.metered.ca:80?transport=tcp', 'turn:global.relay.metered.ca:443', 'turns:global.relay.metered.ca:443?transport=tcp'], username: MU, credential: MP }
], app: '', key: '' };
