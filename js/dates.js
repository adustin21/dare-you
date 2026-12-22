/* Date helpers + formatting. */
(function (DY) {
  const MIN = 60000;
  const WD = { sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, weds: 3, wednesday: 3,
    thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6 };
  const MON = { jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4, jun: 5, june: 5,
    jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10,
    dec: 11, december: 11 };
  const WD_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function at(d, h, m) { const x = new Date(d); x.setHours(h, m, 0, 0); return x; }
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function sod(d) { return at(d, 0, 0); }
  function sameDay(a, b) { return sod(a).getTime() === sod(b).getTime(); }
  function nextWeekday(now, wd, skipToday) {
    let diff = (wd - now.getDay() + 7) % 7;
    if (diff === 0 && skipToday) diff = 7;
    return addDays(now, diff);
  }
  const pad = (n) => String(n).padStart(2, '0');
  function hm(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }

  function fmtDur(min) {
    min = Math.max(0, Math.round(min));
    if (min < 60) return min + 'm';
    const h = Math.floor(min / 60), m = min % 60;
    if (h >= 48) return Math.round(h / 24) + 'd';
    return m ? `${h}h ${m}m` : `${h}h`;
  }

  function fmtLeft(ms) {
    if (ms <= 0) return 'expired';
    return fmtDur(Math.ceil(ms / MIN));
  }

  function fmtWhen(date, now) {
    date = new Date(date); now = now || new Date();
    const t = hm(date);
    if (sameDay(date, now)) return 'today ' + t;
    if (sameDay(date, addDays(now, 1))) return 'tomorrow ' + t;
    const days = (sod(date) - sod(now)) / 86400000;
    if (days > 0 && days < 7) return WD_SHORT[date.getDay()] + ' ' + t;
    return MON_SHORT[date.getMonth()] + ' ' + date.getDate() + ' ' + t;
  }

  function clock(ms) {
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return (h ? h + ':' + pad(m) : m) + ':' + pad(s % 60);
  }

  DY.dates = { MIN, WD, MON, at, addDays, sod, sameDay, nextWeekday, hm, fmtDur, fmtLeft, fmtWhen, clock };
})(window.DY);
