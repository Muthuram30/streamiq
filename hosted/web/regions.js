export const regions = {
  'South Asia': [
    ['AMD','Ahmedabad, India',27], ['BLR','Bengaluru, India',14], ['MAA','Chennai, India',15],
    ['COK','Kochi, India',17], ['CMB','Colombo, Sri Lanka',28], ['DEL','Delhi, India',35],
    ['DAC','Dhaka, Bangladesh',49], ['HYD','Hyderabad, India',25], ['CCU','Kolkata, India',45],
    ['KTM','Kathmandu, Nepal',49], ['KHI','Karachi, Pakistan',53], ['BOM','Mumbai, India',10]
  ],
  'East and Southeast Asia': [
    ['BKK','Bangkok, Thailand',59], ['PEK','Beijing, China',106], ['SGN','Ho Chi Minh City, Vietnam',64],
    ['HKG','Hong Kong',80], ['CGK','Jakarta, Indonesia',64], ['KUL','Kuala Lumpur, Malaysia',53],
    ['MNL','Manila, Philippines',78], ['KIX','Osaka, Japan',110], ['ICN','Seoul, South Korea',104],
    ['PVG','Shanghai, China',100], ['SIN','Singapore',45], ['TPE','Taipei, Taiwan',90],
    ['NRT','Tokyo, Japan',115]
  ],
  'Oceania': [
    ['AKL','Auckland, New Zealand',175], ['BNE','Brisbane, Australia',148], ['MEL','Melbourne, Australia',150],
    ['PER','Perth, Australia',98], ['SYD','Sydney, Australia',145]
  ],
  'Middle East': [
    ['BAH','Manama, Bahrain',52], ['DOH','Doha, Qatar',55], ['DXB','Dubai, UAE',55],
    ['MCT','Muscat, Oman',49], ['RUH','Riyadh, Saudi Arabia',63], ['TLV','Tel Aviv, Israel',95]
  ],
  'Europe': [
    ['AMS','Amsterdam, Netherlands',132], ['ATH','Athens, Greece',109], ['BCN','Barcelona, Spain',135],
    ['TXL','Berlin, Germany',131], ['BRU','Brussels, Belgium',136], ['CPH','Copenhagen, Denmark',142],
    ['DUB','Dublin, Ireland',150], ['FRA','Frankfurt, Germany',125], ['HEL','Helsinki, Finland',151],
    ['IST','Istanbul, Türkiye',100], ['LIS','Lisbon, Portugal',149], ['LHR','London, UK',140],
    ['MAD','Madrid, Spain',144], ['MXP','Milan, Italy',121], ['MRS','Marseille, France',127],
    ['OSL','Oslo, Norway',149], ['CDG','Paris, France',132], ['PRG','Prague, Czechia',124],
    ['FCO','Rome, Italy',117], ['ARN','Stockholm, Sweden',147], ['VIE','Vienna, Austria',120],
    ['WAW','Warsaw, Poland',130], ['ZRH','Zürich, Switzerland',127]
  ],
  'Africa': [
    ['CAI','Cairo, Egypt',90], ['CPT','Cape Town, South Africa',155], ['CMN','Casablanca, Morocco',146],
    ['JNB','Johannesburg, South Africa',135], ['LOS','Lagos, Nigeria',175], ['NBO','Nairobi, Kenya',96]
  ],
  'North America': [
    ['IAD','Ashburn, USA',214], ['ATL','Atlanta, USA',222], ['BOS','Boston, USA',215],
    ['ORD','Chicago, USA',228], ['DFW','Dallas, USA',239], ['DEN','Denver, USA',236],
    ['LAX','Los Angeles, USA',245], ['MEX','Mexico City, Mexico',255], ['MIA','Miami, USA',230],
    ['YUL','Montréal, Canada',219], ['EWR','New York metro, USA',210], ['SJC','San Jose, USA',235],
    ['SEA','Seattle, USA',232], ['YYZ','Toronto, Canada',220], ['YVR','Vancouver, Canada',237]
  ],
  'Central and South America': [
    ['BOG','Bogotá, Colombia',253], ['EZE','Buenos Aires, Argentina',280], ['LIM','Lima, Peru',274],
    ['PTY','Panama City, Panama',250], ['GIG','Rio de Janeiro, Brazil',274],
    ['SCL','Santiago, Chile',289], ['GRU','São Paulo, Brazil',270]
  ]
};

// Approximate city coordinates for nearest-hub selection on the device.
const coordinates = {
  AMD:[23.02,72.57], BLR:[12.97,77.59], MAA:[13.08,80.27], COK:[9.93,76.27],
  CMB:[6.93,79.85], DEL:[28.61,77.21], DAC:[23.81,90.41], HYD:[17.39,78.49],
  CCU:[22.57,88.36], KTM:[27.72,85.32], KHI:[24.86,67.01], BOM:[19.08,72.88],
  BKK:[13.76,100.50], PEK:[39.90,116.41], SGN:[10.82,106.63], HKG:[22.32,114.17],
  CGK:[-6.21,106.85], KUL:[3.14,101.69], MNL:[14.60,120.98], KIX:[34.69,135.50],
  ICN:[37.57,126.98], PVG:[31.23,121.47], SIN:[1.35,103.82], TPE:[25.03,121.57],
  NRT:[35.68,139.69], AKL:[-36.85,174.76], BNE:[-27.47,153.03], MEL:[-37.81,144.96],
  PER:[-31.95,115.86], SYD:[-33.87,151.21], BAH:[26.23,50.59], DOH:[25.29,51.53],
  DXB:[25.20,55.27], MCT:[23.59,58.41], RUH:[24.71,46.68], TLV:[32.08,34.78],
  AMS:[52.37,4.89], ATH:[37.98,23.73], BCN:[41.39,2.17], TXL:[52.52,13.41],
  BRU:[50.85,4.35], CPH:[55.68,12.57], DUB:[53.35,-6.26], FRA:[50.11,8.68],
  HEL:[60.17,24.94], IST:[41.01,28.98], LIS:[38.72,-9.14], LHR:[51.51,-.13],
  MAD:[40.42,-3.70], MXP:[45.46,9.19], MRS:[43.30,5.37], OSL:[59.91,10.75],
  CDG:[48.86,2.35], PRG:[50.08,14.44], FCO:[41.90,12.50], ARN:[59.33,18.07],
  VIE:[48.21,16.37], WAW:[52.23,21.01], ZRH:[47.38,8.54], CAI:[30.04,31.24],
  CPT:[-33.92,18.42], CMN:[33.57,-7.59], JNB:[-26.20,28.05], LOS:[6.52,3.38],
  NBO:[-1.29,36.82], IAD:[39.04,-77.49], ATL:[33.75,-84.39], BOS:[42.36,-71.06],
  ORD:[41.88,-87.63], DFW:[32.78,-96.80], DEN:[39.74,-104.99], LAX:[34.05,-118.24],
  MEX:[19.43,-99.13], MIA:[25.76,-80.19], YUL:[45.50,-73.57], EWR:[40.71,-74.01],
  SJC:[37.34,-121.89], SEA:[47.61,-122.33], YYZ:[43.65,-79.38], YVR:[49.28,-123.12],
  BOG:[4.71,-74.07], EZE:[-34.60,-58.38], LIM:[-12.05,-77.04], PTY:[8.98,-79.53],
  GIG:[-22.91,-43.17], SCL:[-33.45,-70.67], GRU:[-23.55,-46.63]
};

export function nearestHub(latitude, longitude) {
  const radians = degrees => degrees * Math.PI / 180;
  let nearest;
  let distance = Infinity;
  for (const [code, [lat, lon]] of Object.entries(coordinates)) {
    const score = Math.sin(radians(lat - latitude) / 2) ** 2 +
      Math.cos(radians(latitude)) * Math.cos(radians(lat)) * Math.sin(radians(lon - longitude) / 2) ** 2;
    if (score < distance) {
      nearest = code;
      distance = score;
    }
  }
  return nearest;
}
