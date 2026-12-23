import json
from urllib.parse import quote

def clean_area(item):
    kec = (item.get("kecamatan_nama") or "").strip().title()
    kel = (item.get("kelurahan_nama") or "").strip().title()
    if kec and kel:
        return f"{kel}, {kec}"
    return kec or kel or "Kota Yogyakarta"

with open("jogja_raw.json", "r", encoding="utf-8") as f:
    raw_data = json.load(f)

seen_urls = set()
output = []

for item in raw_data:
    if str(item.get("cctv_status")) != "0":
        continue

    url = item.get("cctv_link", "").strip()
    if not url or url in seen_urls:
        continue
    seen_urls.add(url)

    # Encode spasi di URL agar aman untuk hls.js
    url = url.replace(" ", "%20")

    name = item.get("cctv_title", "").replace("_", " ").strip()
    desc = item.get("cctv_desc", "").strip()

    try:
        lat = float(item["cctv_latitude"])
        lng = float(item["cctv_longitude"])
    except (ValueError, TypeError, KeyError):
        lat, lng = None, None

    output.append({
        "id": f"jog-{item['cctv_id']}",
        "cityId": "yogyakarta",
        "name": name,
        "area": clean_area(item),
        "description": desc or f"Pantauan CCTV publik di {name}.",
        "thumbnail": "",
        "lat": lat,
        "lng": lng,
        "type": "hls",
        "url": url,
        "source": "CCTV Pemkot Yogyakarta",
        "enabled": True
    })

with open("jogja_cameras.json", "w", encoding="utf-8") as f:
    json.dump(output, f, indent=2, ensure_ascii=False)

print(f"Selesai! {len(output)} kamera disimpan ke jogja_cameras.json")