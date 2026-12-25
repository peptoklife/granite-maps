/* THE ONE LEGEND. Every map we publish uses this key: the live site and every
   downloadable PDF, topo or satellite. One color and one wording per meaning.
   To change how something looks, change it here and nowhere else.
   The file is plain data so the PDF-making scripts can read it too
   (strip the first and last line and parse the rest as JSON). */
window.LEGEND =
{
  "roadMain":        { "color": "#ffffff", "dash": false, "width": 5, "label": "Main road" },
  "roadOpen":        { "color": "#ffffff", "dash": false, "label": "Forest road, listed open" },
  "roadClosed":      { "color": "#ff291f", "dash": true,  "label": "Closed road (Forest Service level 1, or BLM)" },
  "roadUnclear":     { "color": "#ffed26", "dash": true,  "label": "High-clearance road, public access not confirmed" },
  "roadOther":       { "color": "#edd19e", "dash": false, "label": "Other road or street (county, town, private), status unknown" },
  "mvumAll":         { "color": "#ff8000", "dash": false, "label": "Road: all vehicles" },
  "mvumHighway":     { "color": "#4080ff", "dash": false, "label": "Road: highway-legal vehicles only" },
  "mvumTrail50":     { "color": "#bf66ff", "dash": false, "label": "Trail: 50 inches wide or less" },
  "mvumMoto":        { "color": "#ff40b3", "dash": false, "label": "Trail: motorcycles only" },
  "mvumSpecial":     { "color": "#00b8ae", "dash": false, "label": "Trail: special designation" },
  "mvumSeasonal":    { "color": "#ff8000", "dash": true,  "label": "Dashed, in any of these colors: open only part of the year" },
  "trailWilderness": { "color": "#0f9d2c", "dash": false, "width": 4, "label": "Hiking trail in wilderness: foot and horse only" },
  "trailMotor":      { "color": "#b45309", "dash": false, "width": 3, "label": "Motor trail: BLM lists it for motorcycle, ATV, UTV or OHV use" },
  "trailOther":      { "color": "#35c152", "dash": true,  "label": "Other trail: motor use not confirmed" },
  "trailSnow":       { "color": "#1e40af", "dash": true,  "width": 3, "label": "Snowmobile trail (Forest Service snow trail)" },
  "wilderness":      { "color": "#2e9e44", "dash": true,  "fill": "rgba(46,158,68,0.28)", "label": "Wilderness: no motor vehicles or bicycles" },
  "landForest":      { "color": "#4fae3a", "dash": false, "width": 1.5, "fill": "rgba(110,210,80,0.16)", "label": "National forest" },
  "landBLM":         { "color": "#ff8c1a", "dash": false, "width": 1.5, "fill": "rgba(255,140,26,0.24)", "label": "BLM land" },
  "landState":       { "color": "#3d8bff", "dash": false, "width": 1.5, "fill": "rgba(61,139,255,0.24)", "label": "State land, park or wildlife area" },
  "landOther":       { "color": "#b06cf0", "dash": false, "width": 1.5, "fill": "rgba(176,108,240,0.24)", "label": "Other federal land" },
  "lotPrivate":      { "color": "#1d6fa5", "dash": false, "width": 1.5, "fill": "rgba(255,196,0,0.18)", "label": "Private property (lines approximate)" },
  "lotPublic":       { "color": "#1d6fa5", "dash": false, "width": 1.5, "fill": "transparent", "label": "Public land (lot lines)" },
  "huntUnit":        { "color": "#f0abfc", "dash": true,  "width": 3, "label": "Hunting unit boundary (ODFW wildlife management unit)" },
  "huntTravel":      { "color": "#be185d", "dash": false, "width": 1.5, "fill": "rgba(190,24,93,0.2)", "label": "Travel management area: motor travel limited in hunting seasons" },
  "huntAccess":      { "color": "#0f766e", "dash": false, "width": 1.5, "fill": "rgba(15,118,110,0.24)", "label": "Access and Habitat area: hunter access by agreement, rules apply" },
  "burn":            { "color": "#7c2d12", "dash": false, "width": 1.5, "fill": "rgba(124,45,18,0.3)", "label": "Past wildfire, 100 acres or more since 1985" },
  "creek":           { "color": "#6fd0ff", "dash": false, "width": 2, "label": "Named creek or river" },
  "lake":            { "color": "#3fa9e0", "dash": false, "width": 1.5, "fill": "rgba(111,208,255,0.3)", "label": "Lake, pond or reservoir" },
  "siteCamp": { "color": "#c2410c", "label": "Campground", "icon": [[[5,2.2],[8.2,7.6],[5.9,7.6],[5,5.6],[4.1,7.6],[1.8,7.6]]] },
  "siteTrailhead": { "color": "#166534", "label": "Trailhead", "icon": [[[4.6,2],[5.4,2],[5.4,8],[4.6,8]],[[2.2,2.8],[6.8,2.8],[8.2,4],[6.8,5.2],[2.2,5.2]]] },
  "siteCabin": { "color": "#7c2d92", "label": "Forest Service rental (overnight)", "icon": [[[5,2],[8.4,4.8],[7.4,4.8],[7.4,7.8],[5.7,7.8],[5.7,5.9],[4.3,5.9],[4.3,7.8],[2.6,7.8],[2.6,4.8],[1.6,4.8]]] },
  "sitePicnic": { "color": "#a16207", "label": "Picnic or day use area", "icon": [[[1.8,3.4],[8.2,3.4],[8.2,4.3],[1.8,4.3]],[[1.2,5.4],[8.8,5.4],[8.8,6.1],[1.2,6.1]],[[3.6,4.3],[4.4,4.3],[3.2,7.8],[2.4,7.8]],[[5.6,4.3],[6.4,4.3],[7.6,7.8],[6.8,7.8]]] },
  "siteBoat": { "color": "#1d4ed8", "label": "Boat launch", "icon": [[[1.6,6],[8.4,6],[7.2,7.8],[2.8,7.8]],[[5.2,1.8],[5.2,5.4],[2.4,5.4]],[[5.8,3],[7.8,5.4],[5.8,5.4]]] },
  "siteSno": { "color": "#0e7490", "label": "Sno-park", "icon": [[[4.55,1.9],[5.45,1.9],[5.45,8.1],[4.55,8.1]],[[7.46,3.06],[7.91,3.84],[2.54,6.94],[2.09,6.16]],[[2.09,3.84],[2.54,3.06],[7.91,6.16],[7.46,6.94]]] },
  "siteInfo": { "color": "#374151", "label": "Point of interest, lodge or ski area", "icon": [[[4.4,2],[5.6,2],[5.6,3.2],[4.4,3.2]],[[4.4,4],[5.6,4],[5.6,8],[4.4,8]]] },
  "siteFuel": { "color": "#b45309", "label": "Fuel", "icon": [[[2.6,2.2],[6,2.2],[6,7.8],[2.6,7.8]],[[6.5,3],[7.8,4.2],[7.8,7],[7,7],[7,4.7],[6,3.8]]] },
  "siteMedical": { "color": "#be123c", "label": "Hospital or clinic", "icon": [[[4.2,2],[5.8,2],[5.8,4.2],[8,4.2],[8,5.8],[5.8,5.8],[5.8,8],[4.2,8],[4.2,5.8],[2,5.8],[2,4.2],[4.2,4.2]]] },
  "siteRanger": { "color": "#4d7c0f", "label": "Ranger station", "icon": [[[2.4,2.4],[7.6,2.4],[7.6,5],[5,8.2],[2.4,5]]] },
  "siteLookout": { "color": "#78350f", "label": "Fire lookout", "icon": [[[3,2.2],[7,2.2],[7,4.2],[3,4.2]],[[3.6,4.2],[4.4,4.2],[3.4,8],[2.5,8]],[[5.6,4.2],[6.4,4.2],[7.5,8],[6.6,8]]] },
  "siteHotSpring": { "color": "#db2777", "label": "Hot spring", "icon": [[[1.8,5.8],[8.2,5.8],[6.8,7.9],[3.2,7.9]],[[3,2.4],[3.7,2.4],[3.7,5],[3,5]],[[4.65,1.8],[5.35,1.8],[5.35,5],[4.65,5]],[[6.3,2.4],[7,2.4],[7,5],[6.3,5]]] },
  "gate": { "color": "#7f1d1d", "label": "Gate or cattle guard (OpenStreetMap)", "icon": [[[1.8,2.4],[2.7,2.4],[2.7,7.8],[1.8,7.8]],[[7.3,2.4],[8.2,2.4],[8.2,7.8],[7.3,7.8]],[[2.7,3.4],[7.3,3.4],[7.3,4.2],[2.7,4.2]],[[2.7,5.4],[7.3,5.4],[7.3,6.2],[2.7,6.2]]] },
  "spring": { "color": "#0369a1", "label": "Spring or seep (USGS)", "icon": [[[5,1.8],[7.2,5.4],[6.6,7.4],[5,8.1],[3.4,7.4],[2.8,5.4]]] },
  "section": { "color": "#ffd9b8", "dash": false, "width": 2, "label": "Township and section line (BLM survey grid)" },
  "mine": { "color": "#111111", "label": "Old mine or prospect (USGS record): stay out", "icon": [[[2.4,3.1],[3.1,2.4],[7.6,6.9],[6.9,7.6]],[[6.9,2.4],[7.6,3.1],[3.1,7.6],[2.4,6.9]]] }
}
;
