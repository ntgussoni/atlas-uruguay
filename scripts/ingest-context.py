"""Build dated map context overlays; these never enter the historical report index."""
import csv,io,json,os,zipfile
from datetime import datetime,timezone
from pathlib import Path
from pyproj import Transformer
from ingest import ROOT,CACHE,PUBLIC,download
import argparse
parser=argparse.ArgumentParser();parser.add_argument('--offline',action='store_true');args=parser.parse_args()
PUBLIC.mkdir(parents=True,exist_ok=True)
transform=Transformer.from_crs('EPSG:32721','EPSG:4326',always_xy=True)
now=datetime.now(timezone.utc).isoformat()
overlays=[]

def point(lng,lat,title,detail,color,extra=None):
 lng,lat=float(lng),float(lat)
 if not (-57<lng<-55 and -36<lat<-34):return None
 return {'type':'Feature','geometry':{'type':'Point','coordinates':[round(lng,6),round(lat,6)]},'properties':{'title':title,'detail':detail,'color':color,**(extra or {})}}

def publish(ident,label,features,description,source,observed):
 features=[f for f in features if f]
 payload={'type':'FeatureCollection','features':features}
 (PUBLIC/(ident+'.geojson')).write_text(json.dumps(payload,ensure_ascii=False,separators=(',',':')))
 overlays.append({'id':ident,'label':label,'url':'/data/'+ident+'.geojson','count':len(features),'description':description,'sourceUrl':source,'observedAt':observed,'fetchedAt':now,'color':features[0]['properties']['color'] if features else '#5c9b82'})
 print(label,len(features),observed,flush=True)

with zipfile.ZipFile(download('https://datos-abiertos.montevideo.gub.uy/Contenedores_domiciliarios.zip','containers.zip',args.offline)) as archive:
 with archive.open(archive.namelist()[0]) as stream:
  rows=list(csv.DictReader(io.TextIOWrapper(stream,encoding='utf-8-sig'),delimiter=';'))
features=[]
for row in rows:
 try:
  lng,lat=transform.transform(float(row['X']),float(row['Y']))
  note=row['MOTIVO'].strip()
  features.append(point(lng,lat,'Container '+row['GID'].strip(),row['TURNO_HORARIO'].strip()+(' · Inactivity note: '+note if note else ''),'#3c7f7b',{'assetId':row['GID'].strip(),'circuit':row['COD_CIRCUITO'].strip(),'inactivityReason':note}))
 except (ValueError,KeyError):continue
publish('containers','Container locations & schedules',features,'Inventory and planned schedules. Includes locations with inactivity notes. Presence does not establish cleanliness or current fullness. Snapshot fetched on the shown date; the source has no row observation timestamp.','https://catalogodatos.gub.uy/dataset/contenedores-de-residuos-domiciliarios-ubicacion-circuitos-y-frecuencia-de-recoleccion',now[:10])

with download('https://ckan-data.montevideo.gub.uy/vistas/levantes-contenedores?format=csv','lifts.csv',args.offline).open(encoding='utf-8-sig',newline='') as stream:rows=list(csv.DictReader(stream))
latest=max(r['fecha_datos'] for r in rows)
positions={}
for row in rows:
 if row['fecha_datos']!=latest:continue
 positions[(row['cod_recorrido'],row['posicion'])]=row
features=[]
for row in positions.values():
 try:
  days=float(row['dias_sin_levantar'])
  if days<0:continue
  features.append(point(row['longitud'],row['latitud'],f"{days:g} days since recorded collection",f"Snapshot {latest} · route {row['cod_recorrido']} · position {row['posicion']}",'#bc6850' if days>=3 else '#809b72',{'daysSinceCollection':days,'snapshotAt':latest,'circuit':row['cod_recorrido'],'position':row['posicion']}))
 except (ValueError,KeyError):continue
publish('collection','Days since container collection',features,'Latest source snapshot by route and position, not individual truck events. Orange means 3+ days since a recorded lift; this is not a fullness reading or proof that a scheduled collection is overdue.','https://catalogodatos.gub.uy/dataset/intendencia-montevideo-informacion-de-levantes-de-contenedores-domiciliarios',latest)

with zipfile.ZipFile(download('https://datos-abiertos.montevideo.gub.uy/contenedores_reciclables.zip','recycling.zip',args.offline)) as archive:
 with archive.open(archive.namelist()[0]) as stream:rows=list(csv.DictReader(io.TextIOWrapper(stream,encoding='utf-8-sig'),delimiter=';'))
features=[]
for row in rows:
 try:
  lng,lat=transform.transform(float(row['THE_GEOM.SDO_POINT.X']),float(row['THE_GEOM.SDO_POINT.Y']))
  features.append(point(lng,lat,row['NOMBRE'].strip() or 'Recycling point',row['TIPO_LOCAL_SEL_DOM'].strip()+' · '+row['OBSERVACIONES'].strip(),'#608a4a',{'assetId':row['GID'].strip()}))
 except (ValueError,KeyError):continue
publish('recycling','Dry recycling points',features,'Reception sites may be inside buildings or supermarkets; opening hours, accepted materials and public access are not verified here. Snapshot fetched on the shown date.','https://catalogodatos.gub.uy/dataset/intendencia-montevideo-contenedores-para-clasificacion-de-residuos-secos-domiciliarios',now[:10])

with download('https://ckan-data.montevideo.gub.uy/vistas/pluviometros_dia_actual?format=csv','rain.csv',args.offline).open(encoding='utf-8-sig',newline='') as stream:rows=list(csv.DictReader(stream))
stations={}
for row in rows:
 if row['estado_medida']!='VALIDADA':continue
 key=row['estacion_id']
 if key not in stations or row['fecha_medida']>stations[key]['fecha_medida']:stations[key]=row
features=[]
for row in stations.values():
 try:
  features.append(point(row['ubicacion_lon'],row['ubicacion_lat'],row['estacion_descripcion'],f"Latest validated precipitation reading: {row['precipitacion']} · {row['fecha_medida']} (Montevideo time)",'#508fb6',{'stationId':row['estacion_id'],'precipitation':float(row['precipitacion']),'measuredAt':row['fecha_medida']}))
 except (ValueError,KeyError):continue
observed=max(r['fecha_medida'] for r in stations.values())
publish('rain','Rainfall stations',features,'Latest validated observation per station in the downloaded snapshot. Readings are not summed or interpolated. This is not a weather forecast or flood alert. Timestamps are America/Montevideo.','https://catalogodatos.gub.uy/dataset/informacion-pluviometrica',observed)
manifest=PUBLIC/'atlas.json';data=json.loads(manifest.read_text());data['overlays']=overlays
manifest.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')))
