# HowManyDomes

自治体や遊園地・テーマパークを名前で検索し、広さを東京ドームに換算する静的サイトです。「面積から調べる」では入力に近い自治体を探せます。

ローカルで確認するには、リポジトリのルートで `python3 -m http.server 8000` を実行し、`http://localhost:8000/` を開きます。GitHub Pagesで配信する際もビルドは不要です。

## データ

画面の「利用データ・ライセンス」に、各データの用途・出典と、OSM抽出データへのリンクを掲載しています。

- 面積は従来版の2025年1月の表を使用。行政区域データとコード・名称を照合できた1,747自治体を検索・比較対象にしています。
- 境界は [国土交通省 国土数値情報・行政区域データ（N03）](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html) を基にした簡略化済みデータ。画面からは選択した都道府県のファイルだけを取得します。
- 施設の輪郭は [© OpenStreetMap contributors（ODbL 1.0）](https://www.openstreetmap.org/copyright)。2026-11-26の遊園地・テーマパーク270件に加え、2026-11-27時点の[Geofabrik日本版](https://download.geofabrik.de/asia/japan.html)から抽出した、名前があり1ha以上の11カテゴリー16,782件を収録しています。面積はOSM輪郭の楕円体面積です。
- 名前検索は全国が対象です。都道府県・市区町村・カテゴリーの条件は施設一覧に適用します。初期表示では施設の索引を取得し、施設の輪郭は選択時に1件分を取得します。異なるOSM IDの重複候補は「輪郭確認中」と表示します。既存のテーマパークと追加データでOSM IDが同じ17件は、両方のカテゴリーと既存の別名を持つ1件にまとめています。
- 施設の所在地はOSMの輪郭とN03の行政区域を重ね、交差面積が最大の市区町村を採用します。輪郭の5%以上を占める他の市区町村も記載し、県境をまたぐ施設は両方の都道府県から探せます。
- 重複確認では、同名・類似名とポリゴンの重なりを確認しました。「東京サマーランド」の施設内建物と「池の平ファミリーランド」の短縮名ポリゴンは全体の輪郭にまとめました。所在地の異なる同名施設や、園内にあっても名前・範囲が別の施設は個別に残しています。元のGeoPackageには全レコードが残っています。
- 背景地図は [国土地理院の淡色地図](https://maps.gsi.go.jp/development/ichiran.html)。背景タイルの表示にはネット接続が必要です。
- 換算基準は [東京ドームの建築面積 46,755 m²](https://www.tokyo-dome.co.jp/dome/about)。提供されたイラストの不透明部分をこの面積に合わせ、緯度とズームに応じて描画します。ドームの並びは面積比較用のイメージで、一部に重なりや境界からのはみ出しがあります。

面積表と境界データの再結合は `node tools/prepare-data.cjs <従来版index.html> <N03を加工したmunicipalitiesディレクトリ> data`。スクリプトは面積や境界が結合できない場合に停止します。

テーマパークを同梱のGeoPackageから更新するには、空間SQLiteを利用できるGDAL環境で `node tools/prepare-theme-parks.cjs data/osm-theme-parks/osm-theme-parks-japan.gpkg data data/osm-theme-parks` を実行します。索引、一括ダウンロード用のGeoJSON、地図が読む `data/osm-facilities/geometry/theme-parks/` の個別ファイルを生成します。第4引数で個別ファイルの出力元ディレクトリ（既定は `data/osm-facilities`）を指定できます。行政区域との交差がない施設や、確認済みの重複関係が変わった施設があると、再確認を促すエラーで停止します。

追加施設のGeoPackageとテーマパークのGeoJSONから配信用データを生成するには、GDALを使える環境で `node tools/prepare-facilities.cjs <追加施設のGeoPackage> data/osm-theme-parks/boundaries.geojson data/osm-facilities` を実行します。
