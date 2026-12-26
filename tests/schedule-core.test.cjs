const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../schedule-core.js');
const base={startDate:'2027-01-02',startTime:'19:00',dailyHours:2,totalHours:7,selectedDays:[6,2],excludedDates:['2027-01-05'],hasBreak:true};
test('skip moves sessions to next valid training date and retains exact training hours',()=>{
 const r=C.generate(base);assert.deepEqual(r.map(x=>x.date),['2027-01-02','2027-01-09','2027-01-12','2027-01-16']);assert.deepEqual(r.map(x=>x.hours),[2,2,2,1]);assert.deepEqual(r.map(x=>x.dayName),['Saturday','Saturday','Tuesday','Saturday']);
 assert.equal(r[0].end,'21:10');assert.equal(r[3].end,'20:00');
});
test('unskip restores selected training day, repeated excluded dates deduplicate',()=>{
 assert.deepEqual(C.generate({...base,excludedDates:[]}).map(x=>x.date),['2027-01-02','2027-01-05','2027-01-09','2027-01-12']);
 assert.deepEqual(C.dateList(['2027-01-05','2027-01-05','2027-02-30']),['2027-01-05']);
});
test('start date excluded and year crossing; weekdays independent of browser timezone',()=>{
 const r=C.generate({...base,startDate:'2026-12-31',selectedDays:[4,5],excludedDates:['2026-12-31','2027-01-01'],totalHours:4,hasBreak:false});
 assert.deepEqual(r.map(x=>x.date),['2027-01-07','2027-01-08']);assert.deepEqual(r.map(x=>x.dayName),['Thursday','Friday']);
});
test('edits are sorted and excluded rows cannot leak into outputs',()=>{
 let r=C.generate(base);r[0].date='2027-01-05';r[3].date='2027-01-01';
 r=C.normalizeRows(r,base.excludedDates);assert.deepEqual(r.map(x=>x.date),['2027-01-01','2027-01-09','2027-01-12']);assert.deepEqual(r.map(x=>x.id),[1,2,3]);
 assert.equal(r[0].dayName,'Friday');
});
test('midnight and break correctly represented in calendar',()=>{
 const [r]=C.generate({...base,startTime:'23:30',totalHours:2});
 assert.equal(r.end,'01:40');assert.equal(r.endDate,'2027-01-03');assert.deepEqual(C.calendarDates(r),['20270102T203000Z','20270102T224000Z']);
});
test('ICS includes every final event only, correct Amman UTC offset, Unicode folding and escaping',()=>{
 const rows=C.generate(base);const opts={course:'دورة تحليل البيانات، Excel; BI\\SQL',trainee:'متدرب\nاختبار',group:'Team, A',excludedDates:base.excludedDates,now:new Date('2026-12-26T17:00:00Z')};
 const ics=C.buildICS(rows,opts);
 assert.equal((ics.match(/BEGIN:VEVENT/g)||[]).length,4);assert.match(ics,/DTSTART:20270102T160000Z/);assert.match(ics,/DTEND:20270102T181000Z/);assert.doesNotMatch(ics,/20270105T/);
 assert.equal((ics.match(/UID:[^\r]+/g)||[]).length,4);assert.equal(new Set(ics.match(/UID:[^\r]+/g)).size,4);
 assert.ok(ics.split('\r\n').every(x=>Buffer.byteLength(x,'utf8')<=75));assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
 const unfolded=ics.replace(/\r\n /g,'');assert.match(unfolded,/Excel\\; BI\\\\SQL/);assert.match(unfolded,/متدرب\\nاختبار/);assert.match(unfolded,/Team\\, A/);
 assert.equal(ics,C.buildICS(rows,opts));assert.throws(()=>C.buildICS([],opts),/No sessions/);
});
test('invalid dates, empty weekdays, and invalid durations fail rather than silently generating stale data',()=>{
 assert.throws(()=>C.generate({...base,startDate:'2027-02-30'}),/Invalid date/);assert.throws(()=>C.generate({...base,selectedDays:[]}),/Select/);
 assert.throws(()=>C.generate({...base,dailyHours:0}),/Invalid/);
});
