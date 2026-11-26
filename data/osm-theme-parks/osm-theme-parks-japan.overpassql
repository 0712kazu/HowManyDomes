[out:json][timeout:120];
area["boundary"="administrative"]["admin_level"="2"]["ISO3166-1"="JP"]->.japan;
(
  nwr["tourism"~"^(theme_park|amusement_park)$"](area.japan);
  nwr["leisure"~"^(theme_park|amusement_park)$"](area.japan);
)->.parks;
.parks out meta geom;
.parks out count;
