/* Sleeve Statistics: persistent per-play listening history and interactive discovery dashboard. */
(function () {
  'use strict';
  const DAY = 86400000;
  let range = '30d';
  let customFrom = '';
  let customTo = '';
  let lastProgressTime = null;
  let lastPersistAt = 0;
  let activeTrackId = null;

  function statEscape(value) {
    return String(value == null ? '' : value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }
  function statTracks() { return (Array.isArray(playlist) ? playlist : []).filter(t => t && t.kind !== 'video'); }
  function statEvents() {
    return statTracks().flatMap(track => (Array.isArray(track.playHistory) ? track.playHistory : []).map(event => ({
      ...event, trackId: event.trackId == null ? track.id : event.trackId,
      title: event.title || track.title || 'Untitled',
      artist: event.artist || track.artist || 'Unknown Artist',
      album: event.album || track.album || 'Unknown Album',
      genre: event.genre || track.genre || 'Unknown Genre',
      duration: Number(event.duration || track.duration) || 0,
      listenedSeconds: Math.max(0, Number(event.listenedSeconds) || 0),
      startedAt: Number(event.startedAt) || 0
    })).filter(event => event.startedAt > 0));
  }
  function statRangeBounds() {
    const now = new Date();
    if (range === 'all') return { from: 0, to: Date.now() };
    if (range === 'custom') {
      const from = customFrom ? new Date(customFrom + 'T00:00:00').getTime() : 0;
      const to = customTo ? new Date(customTo + 'T23:59:59').getTime() : Date.now();
      return { from, to };
    }
    if (range === 'year') return { from: new Date(now.getFullYear(),0,1).getTime(), to: Date.now() };
    const days = range === '7d' ? 7 : range === '90d' ? 90 : 30;
    return { from: Date.now() - days * DAY, to: Date.now() };
  }
  function statFilteredEvents() {
    const bounds = statRangeBounds();
    return statEvents().filter(event => event.startedAt >= bounds.from && event.startedAt <= bounds.to);
  }
  function statDuration(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    const h = Math.floor(s/3600), m = Math.floor((s%3600)/60);
    return h ? h + 'h ' + m + 'm' : m + 'm';
  }
  function statDate(ts, options) { return new Date(ts).toLocaleDateString(undefined, options || { month:'short', day:'numeric' }); }
  function statGroup(events, keyFn) {
    const map = new Map();
    events.forEach(event => {
      const key = keyFn(event);
      let row = map.get(key);
      if (!row) { row = { name:key, plays:0, listened:0, tracks:new Set(), artists:new Set(), albums:new Set(), latest:0, events:[] }; map.set(key,row); }
      row.plays++; row.listened += event.listenedSeconds; row.tracks.add(String(event.trackId));
      row.artists.add(event.artist); row.albums.add(event.album); row.latest=Math.max(row.latest,event.startedAt); row.events.push(event);
    });
    return Array.from(map.values()).sort((a,b)=>b.plays-a.plays || b.listened-a.listened || a.name.localeCompare(b.name));
  }
  function statSessions(events) {
    const ordered=events.slice().sort((a,b)=>a.startedAt-b.startedAt), sessions=[];
    ordered.forEach(event=>{
      let session=sessions[sessions.length-1];
      if(!session||event.startedAt-session.lastPlayedAt>30*60*1000){session={events:[],startedAt:event.startedAt,lastPlayedAt:event.startedAt,listened:0,artists:new Set(),genres:new Set()};sessions.push(session);}
      session.events.push(event);session.lastPlayedAt=event.startedAt;session.listened+=event.listenedSeconds;session.artists.add(event.artist);if(event.genre&&event.genre!=='Unknown Genre')session.genres.add(event.genre);
    });
    return sessions;
  }
  function statGenrePairs(events) {
    const pairs=new Map();
    statSessions(events).forEach(session=>{
      const names=Array.from(session.genres).sort();
      for(let i=0;i<names.length;i++)for(let j=i+1;j<names.length;j++){
        const key=names[i]+' + '+names[j];pairs.set(key,(pairs.get(key)||0)+1);
      }
    });
    return Array.from(pairs,([name,sessions])=>({name,sessions})).sort((a,b)=>b.sessions-a.sessions).slice(0,8);
  }
  function statArtistMomentum(events) {
    if(!events.length)return [];
    const ordered=events.slice().sort((a,b)=>a.startedAt-b.startedAt), midpoint=ordered[Math.floor(ordered.length/2)].startedAt;
    const map=new Map();
    ordered.forEach(e=>{let row=map.get(e.artist);if(!row)map.set(e.artist,row={name:e.artist,earlier:0,recent:0,first:e.startedAt,last:e.startedAt,plays:0});row.plays++;row.last=e.startedAt;row.first=Math.min(row.first,e.startedAt);if(e.startedAt<midpoint)row.earlier++;else row.recent++;});
    return Array.from(map.values()).sort((a,b)=>(b.recent-b.earlier)-(a.recent-a.earlier)).slice(0,6);
  }
  function statTopTracks(events) {
    return statGroup(events, e => e.title + ' · ' + e.artist).map(row => ({...row, title:row.name.split(' · ')[0], artist:row.name.split(' · ').slice(1).join(' · ')}));
  }
  function statRangeLabel() {
    return ({'7d':'Last 7 days','30d':'Last 30 days','90d':'Last 3 months','year':'This year','all':'All time','custom':'Custom range'})[range] || 'Selected range';
  }
  function statBars(rows, kind, formatter) {
    if (!rows.length) return '<div class="statistics-empty">Not enough listening history yet. New listening sessions will appear here.</div>';
    const max = Math.max(1,...rows.map(r=>r.plays));
    return '<div class="statistics-bars">' + rows.slice(0,10).map((row,i)=>'<button type="button" class="statistics-bar-row" data-stat-detail="'+kind+'" data-stat-value="'+statEscape(row.name)+'"><span class="statistics-bar-label">'+statEscape(row.name)+'</span><span class="statistics-bar-track"><i style="width:'+Math.max(3,Math.round(row.plays/max*100))+'%"></i></span><strong>'+statEscape(formatter ? formatter(row) : row.plays+' plays')+'</strong></button>').join('') + '</div>';
  }
  function statDonut(rows) {
    if (!rows.length) return '<div class="statistics-empty">Genre insights will appear as you listen to tagged music.</div>';
    const total = rows.reduce((n,r)=>n+r.plays,0) || 1;
    let cursor=0;
    const stops=rows.slice(0,8).map((r,i)=>{const start=cursor;cursor+=r.plays/total*100;return 'var(--stat-color-'+(i%8)+') '+start+'% '+cursor+'%';});
    return '<div class="statistics-donut-layout"><div class="statistics-donut" style="background:conic-gradient('+stops.join(',')+')"><div><strong>'+total+'</strong><span>plays</span></div></div><div class="statistics-legend">'+rows.slice(0,8).map((r,i)=>'<button type="button" data-stat-detail="genre" data-stat-value="'+statEscape(r.name)+'"><i style="background:var(--stat-color-'+(i%8)+')"></i><span>'+statEscape(r.name)+'</span><strong>'+Math.round(r.plays/total*100)+'%</strong></button>').join('')+'</div></div>';
  }
  function statActivity(events) {
    if (!events.length) return '<div class="statistics-empty">Your activity timeline will build as Sleeve records plays.</div>';
    const buckets=new Map();
    events.forEach(e=>{const d=new Date(e.startedAt);const key=range==='all'||range==='year'?d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'):d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');buckets.set(key,(buckets.get(key)||0)+1);});
    let rows=Array.from(buckets,([name,plays])=>({name,plays})).sort((a,b)=>a.name.localeCompare(b.name));
    if(rows.length>36) rows=rows.slice(-36);
    const max=Math.max(1,...rows.map(r=>r.plays));
    return '<div class="statistics-activity-chart">'+rows.map(r=>'<button type="button" class="statistics-activity-column" data-stat-detail="period" data-stat-value="'+r.name+'" title="'+statEscape(r.name)+': '+r.plays+' plays"><i style="height:'+Math.max(4,r.plays/max*100)+'%"></i><span>'+statEscape(r.name.slice(-2))+'</span></button>').join('')+'</div><div class="statistics-chart-caption">Each column represents '+(range==='all'||range==='year'?'a month':'a day')+'. Select one to inspect its listening report.</div>';
  }
  function statInsights(events, tracks) {
    const insights=[];
    const genres=statGroup(events,e=>e.genre).filter(r=>r.name!=='Unknown Genre');
    const artists=statGroup(events,e=>e.artist).filter(r=>r.name!=='Unknown Artist');
    const albums=statGroup(events,e=>e.album).filter(r=>r.name!=='Unknown Album');
    const hours=Array(24).fill(0); events.forEach(e=>hours[new Date(e.startedAt).getHours()]++);
    const peakHour=hours.indexOf(Math.max(0,...hours));
    const days=Array(7).fill(0);events.forEach(e=>days[new Date(e.startedAt).getDay()]++);
    const peakDay=days.indexOf(Math.max(0,...days));
    if(events.length && artists.length) insights.push({title:'Your current repeat favorite',body:artists[0].name+' leads this period with '+artists[0].plays+' recorded plays.'});
    if(events.length && genres.length) insights.push({title:'The sound of this period',body:genres[0].name+' is your most-played tagged genre, representing '+Math.round(genres[0].plays/events.length*100)+'% of recorded plays.'});
    if(events.length) insights.push({title:'Your listening rhythm',body:'You started the most tracks on '+['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][peakDay]+'s, with the busiest hour around '+new Date(2000,0,1,peakHour).toLocaleTimeString([], {hour:'numeric'})+'.'});
    if(albums.length>1) insights.push({title:'Album explorer',body:'You visited '+albums.length+' different albums in this period. '+albums[0].name+' was the most revisited.'});
    const never=tracks.filter(t=>(Number(t.playCount)||0)===0);
    if(never.length) insights.push({title:'Still waiting to be discovered',body:never.length+' tracks in your library have no recorded play yet.'});
    const unplayedAlbums=new Set(never.map(t=>t.album||'Unknown Album'));
    if(unplayedAlbums.size) insights.push({title:'Unexplored album shelf',body:unplayedAlbums.size+' album names still have at least one track with no recorded play.'});
    if(events.length<5) insights.push({title:'More discoveries are on the way',body:'A few more listening sessions will make patterns and comparisons more meaningful. Sleeve only reports signals it has actually recorded.'});
    return insights;
  }
  function renderStatisticsPage() {
    const root=document.getElementById('statisticsContent'); if(!root) return;
    const tracks=statTracks(), events=statFilteredEvents(), allEvents=statEvents();
    const plays=events.length, listened=events.reduce((n,e)=>n+e.listenedSeconds,0);
    const uniqueTracks=new Set(events.map(e=>String(e.trackId))).size;
    const artists=statGroup(events,e=>e.artist), albums=statGroup(events,e=>e.album), genres=statGroup(events,e=>e.genre);
    const topTracks=statTopTracks(events);
    const topArtist=artists[0], topAlbum=albums[0], topTrack=topTracks[0];
    const legacyPlays=tracks.reduce((n,t)=>n+(Number(t.playCount)||0),0);
    const historyReady=allEvents.length>0;
    const hourBuckets=Array(24).fill(0), dayBuckets=Array(7).fill(0);
    events.forEach(e=>{hourBuckets[new Date(e.startedAt).getHours()]++;dayBuckets[new Date(e.startedAt).getDay()]++;});
    const peakHour=hourBuckets.indexOf(Math.max(0,...hourBuckets)), peakDay=dayBuckets.indexOf(Math.max(0,...dayBuckets));
    const dayNames=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    const playedIds=new Set(tracks.filter(t=>(Number(t.playCount)||0)>0).map(t=>String(t.id)));
    const unplayed=tracks.filter(t=>!playedIds.has(String(t.id)));
    const albumMap=new Map();tracks.forEach(t=>{const key=(t.artist||'Unknown Artist')+' · '+(t.album||'Unknown Album');let a=albumMap.get(key);if(!a)albumMap.set(key,a={name:key,total:0,played:0});a.total++;if(playedIds.has(String(t.id)))a.played++;});
    const partialAlbums=Array.from(albumMap.values()).filter(a=>a.played>0&&a.played<a.total).sort((a,b)=>(b.played/b.total)-(a.played/a.total));
    const fullyExplored=Array.from(albumMap.values()).filter(a=>a.total>0&&a.played===a.total).length;
    const discoveries=statInsights(events,tracks);
    const sessions=statSessions(events), averageSession=sessions.length?sessions.reduce((n,x)=>n+x.listened,0)/sessions.length:0;
    const averageTracksPerSession=sessions.length?sessions.reduce((n,x)=>n+x.events.length,0)/sessions.length:0;
    const completed=events.filter(e=>e.completed).length;
    const partialAlbumsForRange=statGroup(events,e=>e.artist+' · '+e.album).map(row=>({name:row.name,plays:row.plays,tracks:row.tracks.size,completed:row.events.filter(e=>e.completed).length}));
    const crossovers=statGenrePairs(events), momentum=statArtistMomentum(events);
    const maxHour=Math.max(1,...hourBuckets);
    const hourChart='<div class="statistics-hour-grid">'+hourBuckets.map((n,i)=>'<button type="button" data-stat-detail="hour" data-stat-value="'+i+'" title="'+new Date(2000,0,1,i).toLocaleTimeString([], {hour:'numeric'})+': '+n+' plays"><i style="height:'+Math.max(3,n/maxHour*100)+'%"></i><span>'+i+'</span></button>').join('')+'</div>';
    root.innerHTML=
      '<div class="statistics-data-note">'+(historyReady?'Per-play history is being recorded from this update onward.':'Your detailed play timeline starts with this update; existing lifetime play counters are shown separately where relevant.')+'</div>'+
      '<div class="statistics-metric-grid">'+
        '<article><span>LISTENING TIME</span><strong>'+statDuration(listened)+'</strong><small>Measured playback time in this range</small></article>'+
        '<article><span>TRACK STARTS</span><strong>'+plays.toLocaleString()+'</strong><small>Recorded play starts</small></article>'+
        '<article><span>UNIQUE TRACKS</span><strong>'+uniqueTracks.toLocaleString()+'</strong><small>Different tracks started</small></article>'+
        '<article><span>ARTISTS DISCOVERED</span><strong>'+artists.length.toLocaleString()+'</strong><small>Artists heard in this range</small></article>'+
      '</div>'+
      '<div class="statistics-section-grid">'+
        '<section class="statistics-panel statistics-panel-wide"><div class="statistics-panel-head"><div><span>THE BIG PICTURE</span><h3>Listening activity</h3></div><small>'+statEscape(statRangeLabel())+'</small></div>'+statActivity(events)+'</section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>YOUR SOUND</span><h3>Genre distribution</h3></div><small>By recorded plays</small></div>'+statDonut(genres)+'</section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>YOUR FAVORITES</span><h3>Top artists</h3></div><small>Tap to explore</small></div>'+statBars(artists,'artist',r=>r.plays+' plays')+'</section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>ON REPEAT</span><h3>Top tracks</h3></div><small>Tap to explore</small></div>'+statBars(topTracks,'track',r=>r.plays+' plays')+'</section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>ALBUM JOURNEYS</span><h3>Most revisited albums</h3></div><small>Tap to explore</small></div>'+statBars(albums,'album',r=>r.plays+' plays')+'</section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>WHEN YOU LISTEN</span><h3>Time of day</h3></div><small>Starts by local hour</small></div>'+hourChart+'<div class="statistics-chart-caption">Most active hour: '+new Date(2000,0,1,peakHour).toLocaleTimeString([], {hour:'numeric'})+'</div></section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>WEEKLY RHYTHM</span><h3>Your most active days</h3></div><small>Recorded starts</small></div><div class="statistics-day-grid">'+dayBuckets.map((n,i)=>'<button type="button" data-stat-detail="weekday" data-stat-value="'+i+'"><strong>'+n+'</strong><span>'+dayNames[i]+'</span></button>').join('')+'</div><div class="statistics-chart-caption">Most active day: '+dayNames[peakDay]+'</div></section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>LIBRARY EXPLORATION</span><h3>How much have you explored?</h3></div></div><div class="statistics-explore-number">'+playedIds.size+' <small>of '+tracks.length+' tracks played at least once</small></div><div class="statistics-progress"><i style="width:'+(tracks.length?playedIds.size/tracks.length*100:0)+'%"></i></div><div class="statistics-explore-stats"><span>'+unplayed.length+' never played</span><span>'+fullyExplored+' fully explored albums</span><span>'+partialAlbums.length+' partly explored albums</span></div><button class="statistics-text-action" type="button" data-stat-detail="unplayed" data-stat-value="all">Explore unplayed tracks</button></section>'+
      '</div>'+
      '<section class="statistics-panel statistics-insights"><div class="statistics-panel-head"><div><span>THINGS YOU MIGHT NOT HAVE NOTICED</span><h3>Listening discoveries</h3></div><small>Based on your actual library data</small></div><div class="statistics-insight-grid">'+discoveries.map((x,i)=>'<article><span>0'+(i+1)+'</span><h4>'+statEscape(x.title)+'</h4><p>'+statEscape(x.body)+'</p></article>').join('')+'</div></section>'+
      '<section class="statistics-panel statistics-library-detail"><div class="statistics-panel-head"><div><span>YOUR COLLECTION</span><h3>Library exploration</h3></div></div><div class="statistics-library-columns"><div><strong>'+unplayed.length+'</strong><span>Tracks never played</span><button type="button" data-stat-detail="unplayed" data-stat-value="all">See tracks</button></div><div><strong>'+partialAlbums.length+'</strong><span>Albums partly explored</span><button type="button" data-stat-detail="partialAlbums" data-stat-value="all">See albums</button></div><div><strong>'+legacyPlays.toLocaleString()+'</strong><span>Lifetime play counter</span><small>Includes older plays that do not have individual timestamps</small></div><div><strong>'+allEvents.length.toLocaleString()+'</strong><span>Detailed play records</span><small>Recorded since this Statistics update</small></div></div></section>'+
      '<div class="statistics-section-grid">'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>HOW YOU LISTEN</span><h3>Listening sessions</h3></div><small>30-minute gaps define a new session</small></div><div class="statistics-session-metrics"><div><strong>'+sessions.length+'</strong><span>Sessions</span></div><div><strong>'+averageTracksPerSession.toFixed(1)+'</strong><span>Tracks per session</span></div><div><strong>'+statDuration(averageSession)+'</strong><span>Measured time per session</span></div></div><div class="statistics-chart-caption">A session groups nearby play starts. This is a useful estimate, not a claim that every track was played continuously.</div></section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>GENRE CROSSOVERS</span><h3>Sounds you combine</h3></div><small>Genres heard in the same session</small></div>'+(crossovers.length?crossovers.map(x=>'<div class="statistics-detail-row"><span>'+statEscape(x.name)+'</span><strong>'+x.sessions+' sessions</strong></div>').join(''):'<div class="statistics-empty">More sessions with multiple tagged genres are needed to find crossovers.</div>')+'</section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>ARTIST MOMENTUM</span><h3>Who is rising lately?</h3></div><small>Earlier half vs. recent half of this range</small></div>'+(momentum.length?momentum.map(x=>'<div class="statistics-detail-row"><span>'+statEscape(x.name)+'<small>'+x.earlier+' earlier · '+x.recent+' recent</small></span><strong>'+(x.recent>x.earlier?'↑ gaining':x.recent<x.earlier?'↓ quieter':'→ steady')+'</strong></div>').join(''):'<div class="statistics-empty">Artist momentum appears after a few plays.</div>')+'</section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>TRACK COMPLETION</span><h3>Finished listens</h3></div><small>Only full playback endings count</small></div><div class="statistics-explore-number">'+completed+' <small>of '+plays+' recorded starts completed</small></div><div class="statistics-progress"><i style="width:'+(plays?completed/plays*100:0)+'%"></i></div><div class="statistics-chart-caption">Sleeve records completion when playback reaches the end. A manual stop or skip is not treated as a completed listen.</div></section>'+
      '</div>'+
      '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>DATA TRANSPARENCY</span><h3>What Sleeve can and cannot know yet</h3></div></div><div class="statistics-data-capabilities"><div><strong>Recorded</strong><span>Play start time, track/artist/album/genre snapshot, measured playback progress, and natural completion.</span></div><div><strong>Not reconstructed</strong><span>Older play dates, past listening durations, and historical skip reasons are not available from the old lifetime counters.</span></div><div><strong>Skip analysis</strong><span>Skip-specific patterns are not shown as facts yet. A track change can happen for several reasons, so Sleeve avoids guessing why.</span></div></div></section>';
    root.querySelectorAll('[data-stat-range]').forEach(btn=>btn.classList.toggle('active',btn.dataset.statRange===range));
    const custom=document.getElementById('statisticsCustomRange'); if(custom) custom.hidden=range!=='custom';
  }
  function showStatisticsDrilldown(kind,value) {
    const panel=document.getElementById('statisticsDrilldown'), title=document.getElementById('statisticsDrilldownTitle'), content=document.getElementById('statisticsDrilldownContent');
    if(!panel||!content) return;
    const events=statFilteredEvents(), tracks=statTracks();
    let selected=[], heading=value, intro='';
    if(kind==='genre'||kind==='artist'||kind==='album') selected=events.filter(e=>String(e[kind]||'')===value);
    else if(kind==='track') selected=events.filter(e=>(e.title+' · '+e.artist)===value);
    else if(kind==='hour'){selected=events.filter(e=>new Date(e.startedAt).getHours()===Number(value));heading=new Date(2000,0,1,Number(value)).toLocaleTimeString([], {hour:'numeric'});intro='Tracks started around this hour.';}
    else if(kind==='weekday'){selected=events.filter(e=>new Date(e.startedAt).getDay()===Number(value));heading=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][Number(value)];intro='Listening sessions that began on this weekday.';}
    else if(kind==='period'){selected=events.filter(e=>{const d=new Date(e.startedAt);const key=range==='all'||range==='year'?d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'):d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');return key===value;});heading=value;intro='A closer look at this activity period.';}
    else if(kind==='unplayed'){const rows=tracks.filter(t=>(Number(t.playCount)||0)===0);heading='Tracks not yet played';intro=rows.length+' tracks have no recorded play counter.';content.innerHTML=statTrackRows(rows);panel.hidden=false;panel.scrollIntoView({behavior:'smooth',block:'start'});title.textContent=heading;return;}
    else if(kind==='partialAlbums'){const groups=new Map();tracks.forEach(t=>{const k=(t.artist||'Unknown Artist')+' · '+(t.album||'Unknown Album');if(!groups.has(k))groups.set(k,[]);groups.get(k).push(t);});const rows=Array.from(groups,([name,items])=>({name,items,played:items.filter(t=>(Number(t.playCount)||0)>0).length})).filter(x=>x.played>0&&x.played<x.items.length);heading='Partly explored albums';content.innerHTML=rows.length?rows.map(x=>'<div class="statistics-detail-row"><strong>'+statEscape(x.name)+'</strong><span>'+x.played+' / '+x.items.length+' tracks played</span></div>').join(''):'<div class="statistics-empty">No partly explored albums found.</div>';panel.hidden=false;panel.scrollIntoView({behavior:'smooth',block:'start'});title.textContent=heading;return;}
    const listened=selected.reduce((n,e)=>n+e.listenedSeconds,0);
    const uniqueArtists=new Set(selected.map(e=>e.artist)), uniqueAlbums=new Set(selected.map(e=>e.album));
    const top=statTopTracks(selected).slice(0,12);
    const recent=selected.slice().sort((a,b)=>b.startedAt-a.startedAt).slice(0,12);
    content.innerHTML='<p class="statistics-drilldown-intro">'+statEscape(intro||('A detailed report for '+heading+'.'))+'</p><div class="statistics-drilldown-metrics"><div><strong>'+selected.length+'</strong><span>Play starts</span></div><div><strong>'+statDuration(listened)+'</strong><span>Measured listening</span></div><div><strong>'+uniqueArtists.size+'</strong><span>Artists</span></div><div><strong>'+uniqueAlbums.size+'</strong><span>Albums</span></div></div><h4>Most played tracks</h4>'+(top.length?top.map((e,i)=>'<div class="statistics-detail-row"><span><b>'+(i+1)+'.</b> '+statEscape(e.title)+'<small>'+statEscape(e.artist)+'</small></span><strong>'+e.plays+' plays</strong></div>').join(''):'<div class="statistics-empty">No track records in this selection.</div>')+'<h4>Recent plays</h4>'+(recent.length?recent.map(e=>'<div class="statistics-detail-row"><span>'+statEscape(e.title)+'<small>'+statEscape(e.artist)+' · '+statEscape(e.album)+'</small></span><strong>'+statDate(e.startedAt,{month:'short',day:'numeric',year:'numeric'})+' · '+new Date(e.startedAt).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})+'</strong></div>').join(''):'<div class="statistics-empty">No recent plays in this selection.</div>');
    panel.hidden=false; title.textContent=heading; panel.scrollIntoView({behavior:'smooth',block:'start'});
  }
  function statTrackRows(rows) {
    return rows.length?rows.slice(0,100).map(t=>'<div class="statistics-detail-row"><span>'+statEscape(t.title)+'<small>'+statEscape(t.artist||'Unknown Artist')+' · '+statEscape(t.album||'Unknown Album')+'</small></span><strong>Never played</strong></div>').join(''):'<div class="statistics-empty">Every track has a recorded play.</div>';
  }
  function openStatisticsPage() {
    document.body.classList.add('statistics-page-active');
    document.getElementById('statisticsPage').hidden=false;
    document.getElementById('navStats')?.classList.add('active');
    document.querySelectorAll('.nav-item').forEach(btn=>{if(btn.id!=='navStats')btn.classList.remove('active');});
    renderStatisticsPage();
  }
  function closeStatisticsPage() {
    document.body.classList.remove('statistics-page-active');
    document.getElementById('statisticsPage').hidden=true;
    document.getElementById('navStats')?.classList.remove('active');
    document.getElementById('navHome')?.classList.add('active');
  }
  function refreshStatisticsIfOpen() { if(document.body.classList.contains('statistics-page-active')) renderStatisticsPage(); }
  document.getElementById('statisticsClose')?.addEventListener('click',closeStatisticsPage);
  document.getElementById('statisticsDrilldownClose')?.addEventListener('click',()=>{document.getElementById('statisticsDrilldown').hidden=true;});
  document.getElementById('navStats')?.addEventListener('click',openStatisticsPage);
  document.getElementById('navHome')?.addEventListener('click',closeStatisticsPage);
  document.querySelectorAll('.nav-item:not(#navStats)').forEach(btn=>btn.addEventListener('click',()=>{if(document.body.classList.contains('statistics-page-active'))closeStatisticsPage();}));
  document.getElementById('statisticsPage')?.addEventListener('click',event=>{
    const rangeBtn=event.target.closest('[data-stat-range]');
    if(rangeBtn){range=rangeBtn.dataset.statRange;renderStatisticsPage();return;}
    const detail=event.target.closest('[data-stat-detail]');
    if(detail)showStatisticsDrilldown(detail.dataset.statDetail,detail.dataset.statValue);
  });
  document.getElementById('statisticsDateFrom')?.addEventListener('change',event=>{customFrom=event.target.value;renderStatisticsPage();});
  document.getElementById('statisticsDateTo')?.addEventListener('change',event=>{customTo=event.target.value;renderStatisticsPage();});
  if(typeof mediaEl!=='undefined'&&mediaEl){
    mediaEl.addEventListener('timeupdate',()=>{
      if(typeof currentIndex!=='number'||currentIndex<0)return;
      const track=playlist[currentIndex];if(!track||!Array.isArray(track.playHistory))return;
      const event=track.playHistory.findLast?track.playHistory.findLast(x=>x.id===track._activePlayHistoryId):track.playHistory.slice().reverse().find(x=>x.id===track._activePlayHistoryId);
      if(!event)return;
      const now=Number(mediaEl.currentTime)||0;
      if(lastProgressTime!==null&&activeTrackId===track.id){const delta=now-lastProgressTime;if(delta>0&&delta<=4)event.listenedSeconds=Math.round((event.listenedSeconds||0)+delta);}
      lastProgressTime=now;activeTrackId=track.id;
      if(Date.now()-lastPersistAt>15000){lastPersistAt=Date.now();if(!track.remoteNetworkTrack)dbPut(track);refreshStatisticsIfOpen();}
    });
    mediaEl.addEventListener('play',()=>{lastProgressTime=Number(mediaEl.currentTime)||0;activeTrackId=typeof currentIndex==='number'&&currentIndex>=0?playlist[currentIndex]?.id:null;});
    mediaEl.addEventListener('pause',()=>{if(typeof currentIndex==='number'&&currentIndex>=0){const track=playlist[currentIndex];if(track&&!track.remoteNetworkTrack&&Array.isArray(track.playHistory))dbPut(track);}lastProgressTime=null;});
    mediaEl.addEventListener('ended',()=>{
      if(typeof currentIndex!=='number'||currentIndex<0)return;
      const track=playlist[currentIndex];if(!track)return;
      const event=Array.isArray(track.playHistory)?track.playHistory.find(x=>x.id===track._activePlayHistoryId):null;
      if(event){event.completed=true;event.listenedSeconds=Math.max(Number(event.listenedSeconds)||0,Number(track.duration)||0);if(!track.remoteNetworkTrack)dbPut(track);}
      lastProgressTime=null;refreshStatisticsIfOpen();
    });
  }
  window.openSleeveStatistics = openStatisticsPage;
})();