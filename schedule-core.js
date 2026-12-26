/* Canonical training calendar. Dates are civil dates, not browser-local instants. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.ScheduleCore=api;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const DAY_MS=86400000, ZONE='Asia/Amman';
  const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const iso=d=>new Date(d).toISOString().slice(0,10);
  function dateMs(value){
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('Invalid date');
    const d=Date.parse(value+'T00:00:00Z');
    if(!Number.isFinite(d)||iso(d)!==value)throw Error('Invalid date');
    return d;
  }
  function dateList(values){
    return [...new Set((Array.isArray(values)?values:[]).filter(s=>{try{dateMs(s);return true}catch{return false}}))].sort();
  }
  function timeMinutes(value){
    if(typeof value!=='string'||!/^\d{2}:\d{2}$/.test(value))throw Error('Invalid start time');
    const [h,m]=value.split(':').map(Number);
    if(h>23||m>59)throw Error('Invalid start time');
    return h*60+m;
  }
  function clock(minutes){const n=((minutes%1440)+1440)%1440;return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')}
  function endpoint(date,start,elapsed){
    const n=timeMinutes(start)+elapsed;
    return {date:iso(dateMs(date)+Math.floor(n/1440)*DAY_MS),time:clock(n)};
  }
  function row(date,start,hours,hasBreak,id){
    const startMs=dateMs(date),begin=timeMinutes(start),mins=Math.round(Number(hours)*60);
    if(!Number.isFinite(mins)||mins<=0||mins>1440||Math.abs(Number(hours)*60-mins)>1e-6)throw Error('Invalid session duration');
    const breakMins=hasBreak&&mins>60?10:0, end=endpoint(date,start,mins+breakMins);
    const dayOffset=(dateMs(end.date)-startMs)/DAY_MS;
    const afterDate=dayOffset?' (+'+dayOffset+' day'+(dayOffset===1?'':'s')+')':'';
    let display=start+' - '+end.time+afterDate;
    if(breakMins){
      const mid=clock(begin+Math.floor(mins/2)), after=clock(begin+Math.floor(mins/2)+10);
      display=start+' to '+mid+'<br><span class="text-orange-500 text-[10px]"><i class="fa-solid fa-mug-hot"></i> 10m Break</span><br>'+after+' to '+end.time+afterDate;
    }
    return {id,date,dayName:days[new Date(startMs).getUTCDay()],start,end:end.time,endDate:end.date,
      timeHTML:display,hours:mins/60,hasBreak:!!breakMins};
  }
  function generate({startDate,startTime,dailyHours,totalHours,selectedDays,excludedDates,hasBreak}){
    const start=dateMs(startDate);timeMinutes(startTime);
    const daily=Number(dailyHours)*60,total=Number(totalHours)*60;
    if(!Number.isInteger(daily)||!Number.isInteger(total)||daily<=0||daily>1440||total<=0||total>600000)throw Error('Invalid course hours');
    const selected=new Set((selectedDays||[]).map(Number).filter(n=>Number.isInteger(n)&&n>=0&&n<7));
    if(!selected.size)throw Error('Select at least one training day');
    const excluded=new Set(dateList(excludedDates));
    let left=total, offset=0;
    const result=[],limit=(Math.ceil(total/daily)+excluded.size+1)*7;
    while(left>0&&offset<limit){
      const d=start+offset*DAY_MS,date=iso(d),day=new Date(d).getUTCDay();
      if(selected.has(day)&&!excluded.has(date)){
        const mins=Math.min(daily,left);
        result.push(row(date,startTime,mins/60,hasBreak,result.length+1));left-=mins;
      }
      offset++;
    }
    if(left!==0)throw Error('Could not complete all course hours');
    return result;
  }
  function normalizeRows(values,excludedDates){
    const exclude=new Set(dateList(excludedDates));
    if(!Array.isArray(values))throw Error('Invalid schedule');
    const output=[];
    for(const s of values){
      if(!s||exclude.has(s.date))continue;
      const hasBreak=s.hasBreak===true||(/10m Break/.test(String(s.timeHTML||'')));
      output.push(row(s.date,s.start,s.hours,hasBreak,output.length+1));
    }
    output.sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
    output.forEach((r,i)=>r.id=i+1);
    return output;
  }
  // Turn Amman wall-clock dates/times into UTC timestamps using the browser's IANA timezone data.
  const zoned=new Intl.DateTimeFormat('en-GB',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  function utcDate(date,time){
    const target=dateMs(date)+timeMinutes(time)*60000;
    let candidate=target;
    for(let i=0;i<4;i++){
      const parts=Object.fromEntries(zoned.formatToParts(new Date(candidate)).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
      const shown=Date.UTC(parts.year,parts.month-1,parts.day,parts.hour,parts.minute,parts.second);
      if(shown===target)return new Date(candidate);
      candidate+=target-shown;
    }
    throw Error('This time cannot be represented in Amman');
  }
  const stamp=d=>d.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  function escapeText(s){return String(s??'').replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,')}
  function fold(line){
    const enc=new TextEncoder();let result='',part='',bytes=0;
    for(const ch of line){
      const size=enc.encode(ch).length;
      if(bytes+size>75){result+=part+'\r\n';part=' ';bytes=1;}
      part+=ch;bytes+=size;
    }
    return result+part;
  }
  function hash(value,seed){let h=seed;for(const ch of value){h=Math.imul(h^ch.codePointAt(0),16777619)>>>0}return h.toString(16).padStart(8,'0')}
  function calendarDates(r){return [stamp(utcDate(r.date,r.start)),stamp(utcDate(r.endDate,r.end))]}
  function buildICS(values,{course='Course',trainee='Trainee',group='Individual',excludedDates=[],now=new Date()}={}){
    const rows=normalizeRows(values,excludedDates);
    if(!rows.length)throw Error('No sessions to export');
    const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//X Academy//Training Schedule//EN','CALSCALE:GREGORIAN','X-WR-CALNAME:'+escapeText(course),'X-WR-TIMEZONE:'+ZONE];
    for(const r of rows){
      const [start,end]=calendarDates(r),key=JSON.stringify([trainee,course,group,r.id,start,end]);
      const uid=hash(key,2166136261)+hash(key,3339675911)+'@schedule.xacademy';
      const description='Trainee: '+trainee+'\nGroup: '+group+'\nSession '+r.id+' of '+rows.length+'\nTraining hours: '+r.hours+(r.hasBreak?'\nIncludes 10-minute break':'')+'\nTime zone: '+ZONE;
      lines.push('BEGIN:VEVENT','UID:'+uid,'DTSTAMP:'+stamp(now),'DTSTART:'+start,'DTEND:'+end,
        'SUMMARY:'+escapeText(course+' - Session '+r.id),'DESCRIPTION:'+escapeText(description),'STATUS:CONFIRMED','END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return lines.map(fold).join('\r\n')+'\r\n';
  }
  return {ZONE,days,dateMs,dateList,generate,normalizeRows,calendarDates,buildICS};
});
