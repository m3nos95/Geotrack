import sys
IDS = ["#home-view","#projects-view","#calendar-view","#dashboard-view","#r18-view","#hotmix-view","#precast-view","#chemlab-view","#scan-view","#labarrival-view","#lab-view","#concrete-view","#soillab-view","#fieldhub-view","#labhub-view","#conchub-view","#maptrak-view","#labmap-view",
 "#editOverlay","#editSampleOverlay","#projectOverlay","#slNewSampleOverlay","#slSpecMgmtOverlay","#slRejectModal","#sampleHistoryModal","#sl-delete-modal","#hubNoteModal","#calNoteModal",
 "#setupOverlay","#settingsGroupOverlay","#glossaryOverlay","#userOverlay","#cmdOverlay","#sampleHub","#mobileMoreSheet","#hsSoilQrChoice","#hsPhotoChoice","#hsCamera","#hsReview","#rpt-toolbar",
 "#mapOverlay","#concreteGuideDock","#fieldGuideDock","#tourOverlay","#tourCard"]
G=':root:not([data-skin="retro"]):not([data-theme="paper"]):not([data-theme="sun"])'
S=G+' :is('+', '.join(IDS)+').lt-theme'
GS='html:not([data-skin="retro"]):not([data-theme="paper"]):not([data-theme="sun"]) body:has(#view-container > .view.active:is(.lt-theme, .fc-theme))'
SHELL=GS+' :is(#topbar, #navRail, #mobileNav, #phoneTabBar, #phoneModuleBar)'
src=open(sys.argv[1]).read()
# keep the header comment's literal "$S" mention readable
head,body=src.split('══════════════════════════════════════════════════════════════════════ */',2)[0:2],None
parts=src.split('*/',1)
out=parts[0]+'*/'+parts[1].replace('$ROOT',G).replace('$SHELL',SHELL).replace('$GATE_SHELL',GS).replace('$S',S)
open(sys.argv[2],'w').write(out)
print(len(IDS),'ids')
