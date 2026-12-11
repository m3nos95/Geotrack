// Core Drill characterization cases. Evaluated inside the real LabTrak page by
// core-drill-smoke.mjs (and by the golden generator). Everything here must work the same
// whether the Core Drill screen lives in Field Control or in its own module, because it
// only touches ids, globals and pure render functions. Pins what a core record looks like
// when it loads and when it is shown (session list, core track list, map popup, area-export
// labels) and what gets written (payload sanitiser, the offline-queue column list).
(() => {
  const rows = [
    { id: 'c-1', test_no: '57', core_no: '1', contract: 'T201109502', location: 'SR 1 NB', road: 'SR-1', station: '12+50', lane: 'CL / EB',
      gps_coordinates: '39.158200, -75.524600', thickness_in: 2.25, depth_in: 4, layer_type: 'AC', remarks: 'dry', photo_data: { thumb: 'data:image/jpeg;base64,AAAA', name: 'core.jpg' },
      field_test_id: 'ft-1', sampled_by: 'Mills', date_drilled: '2026-11-04', status: 'open', created_at: '2026-11-04T14:00:00Z' },
    { id: 'c-2', test_no: '57', core_no: 'A2', contract: "T2011-0'95", location: "O'Neill Rd", road: null, station: null, lane: null,
      gps_coordinates: null, thickness_in: 0, depth_in: null, layer_type: 'Binder', remarks: null, photo_data: null,
      field_test_id: 'ft-1', sampled_by: 'Mills', date_drilled: '2026-11-04', status: 'open', created_at: '2026-11-04T14:05:00Z' },
    { id: 'c-3', test_no: '58', core_no: '3', contract: 'T201109502', location: 'SR 1 SB', road: 'SR-1', station: '20+00', lane: 'WB',
      gps_coordinates: '39.1 -75.5', thickness_in: 6.5, depth_in: 12, layer_type: 'Base', remarks: 'wet', photo_data: null,
      field_test_id: 'ft-2', sampled_by: 'Ray', date_drilled: null, status: 'closed', created_at: '2026-11-05T09:00:00Z' },
    { id: 'c-4', test_no: '59', core_no: null, contract: null, location: null, road: null, station: '1+00', lane: 'EB',
      gps_coordinates: null, thickness_in: null, depth_in: null, layer_type: null, remarks: null, photo_data: null,
      field_test_id: null, sampled_by: null, date_drilled: '2026-12-01', status: 'open', created_at: '2026-12-01T10:00:00Z' },
  ];
  const html = id => { const el = document.getElementById(id); return el ? el.innerHTML : null; };
  const text = id => { const el = document.getElementById(id); return el ? el.textContent : null; };
  const saved = { all: window.allCoreDrills, sess: activeFC_sessionCores };
  const out = { fn: {}, track: {}, session: {}, popup: {}, area: {}, payload: {}, nums: {} };
  out.fn = {
    select: FC_CORE_DRILL_SELECT,
    writeKeys: FC_CORE_DRILL_WRITE_KEYS,
    mapSelect: MAP_CORE_DRILL_SELECT,
  };
  window.allCoreDrills = rows.map(r => ({ ...r }));
  const q = document.getElementById('fc_core_filter_contract'); const d = document.getElementById('fc_core_filter_date');
  q.value = ''; d.value = '';
  renderCoreTrack(); out.track.all = html('fc_core_track_list');
  q.value = 't201109502'; renderCoreTrack(); out.track.contract = html('fc_core_track_list');
  q.value = ''; d.value = '2026-11-04'; renderCoreTrack(); out.track.date = html('fc_core_track_list');
  q.value = 'nomatch'; renderCoreTrack(); out.track.none = html('fc_core_track_list');
  q.value = ''; d.value = '';
  activeFC_sessionCores = []; fcRenderCoreList(); out.session.empty = html('fc_core_session_list'); out.session.emptyCount = text('fc_core_session_count');
  activeFC_sessionCores = rows.slice(0, 3).map(r => ({ ...r })); fcRenderCoreList();
  out.session.three = html('fc_core_session_list'); out.session.threeCount = text('fc_core_session_count');
  out.popup = rows.map(r => labMapBuildCorePopup(r));
  out.area = rows.map(r => [labMapAreaRecordLabel('core_drill', r), labMapAreaRecordSub('core_drill', r)]);
  out.payload.sanitized = fcSanitizeCoreDrillPayload({ ...rows[0], status: 'open', bogus: 1, _fc_intent: 'core', id: 'x' });
  out.payload.sanitizedMinimal = fcSanitizeCoreDrillPayload({ core_no: '9', thickness_in: 3 });
  out.nums = {
    norm: [fcNormalizeCoreNo(' A1 '), fcNormalizeCoreNo(null)],
    numeric: ['7', 'A1', ''].map(fcIsNumericCoreNo),
    parse: ['7', 'A1', '007'].map(fcParseCoreNum),
    collect: Array.from(fcCollectCoreSessionNums('T201109502')).sort(),
  };
  window.allCoreDrills = saved.all; activeFC_sessionCores = saved.sess;
  renderCoreTrack(); fcRenderCoreList();
  return out;
})()
