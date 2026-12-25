/* THE ONE LEGEND. Every map we publish uses this key: the live site and every
   downloadable PDF, topo or satellite. One color and one wording per meaning.
   To change how something looks, change it here and nowhere else.
   The file is plain data so the PDF-making scripts can read it too
   (strip the first and last line and parse the rest as JSON). */
window.LEGEND =
{
  "roadMain":        { "color": "#ffffff", "dash": false, "width": 5, "label": "Main road" },
  "roadOpen":        { "color": "#ffffff", "dash": false, "label": "Forest road, listed open" },
  "roadClosed":      { "color": "#ff291f", "dash": true,  "label": "Closed road (Forest Service level 1)" },
  "roadUnclear":     { "color": "#ffed26", "dash": true,  "label": "High-clearance road, public access not confirmed" },
  "roadOther":       { "color": "#edd19e", "dash": false, "label": "Other road or street (county, town, private), status unknown" },
  "mvumAll":         { "color": "#ff8000", "dash": false, "label": "Road: all vehicles" },
  "mvumHighway":     { "color": "#4080ff", "dash": false, "label": "Road: highway-legal vehicles only" },
  "mvumTrail50":     { "color": "#bf66ff", "dash": false, "label": "Trail: 50 inches wide or less" },
  "mvumMoto":        { "color": "#ff40b3", "dash": false, "label": "Trail: motorcycles only" },
  "mvumSpecial":     { "color": "#00b8ae", "dash": false, "label": "Trail: special designation" },
  "mvumSeasonal":    { "color": "#ff8000", "dash": true,  "label": "Dashed, in any of these colors: open only part of the year" },
  "trailWilderness": { "color": "#0f9d2c", "dash": false, "width": 4, "label": "Hiking trail in wilderness: foot and horse only" },
  "trailOther":      { "color": "#35c152", "dash": true,  "label": "Other trail: motor use not confirmed" },
  "wilderness":      { "color": "#2e9e44", "dash": true,  "fill": "rgba(46,158,68,0.28)", "label": "Wilderness: no motor vehicles or bicycles" },
  "landForest":      { "color": "#4fae3a", "dash": false, "width": 1.5, "fill": "rgba(110,210,80,0.16)", "label": "National forest" },
  "landBLM":         { "color": "#ff8c1a", "dash": false, "width": 1.5, "fill": "rgba(255,140,26,0.24)", "label": "BLM land" },
  "landState":       { "color": "#3d8bff", "dash": false, "width": 1.5, "fill": "rgba(61,139,255,0.24)", "label": "State land, park or wildlife area" },
  "landOther":       { "color": "#b06cf0", "dash": false, "width": 1.5, "fill": "rgba(176,108,240,0.24)", "label": "Other federal land" },
  "lotPrivate":      { "color": "#1d6fa5", "dash": false, "width": 1.5, "fill": "rgba(255,196,0,0.18)", "label": "Private property (lines approximate)" },
  "lotPublic":       { "color": "#1d6fa5", "dash": false, "width": 1.5, "fill": "transparent", "label": "Public land (lot lines)" },
  "creek":           { "color": "#6fd0ff", "dash": false, "width": 2, "label": "Named creek or river" },
  "lake":            { "color": "#3fa9e0", "dash": false, "width": 1.5, "fill": "rgba(111,208,255,0.3)", "label": "Lake, pond or reservoir" }
}
;
