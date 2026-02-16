document.addEventListener('DOMContentLoaded', () => {

    const srcBoundOptions = {
        bounds: [-122.8553775, 45.4314992, -122.4235556, 45.6505841],
    };

    const map = new maplibregl.Map({
        container: 'map',
        // style: 'https://tiles.openfreemap.org/styles/positron',
        // style: 'https://tiles.openfreemap.org/styles/liberty',
        style: 'data/efsry9v.json',
        // center: [-122.5927, 45.4885],
        // zoom: 11,
        bounds: srcBoundOptions.bounds,
        hash: true,
    });

    // to facilitate testing/development
    window.map = map;

    // Add zoom and rotation controls to the map.
    map.addControl(new maplibregl.NavigationControl({
        visualizePitch: true,
        visualizeRoll: true,
        showZoom: true,
        showCompass: true
    }));

    map.addControl(new maplibregl.FullscreenControl());

    map.addControl(new maplibregl.GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        trackUserLocation: true,
        fitBoundsOptions: { maxZoom: 15 },
    }));

    // Close sidebar on mobile when clicking the map
    map.on('click', () => {
        document.querySelector('.sidebar').classList.remove('open');
    });

    // Swipe to open/close sidebar on mobile
    let touchStartX = 0;
    let touchStartY = 0;
    const swipeThreshold = 60;

    document.addEventListener('touchstart', (e) => {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
    }, { passive: true });

    document.addEventListener('touchend', (e) => {
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        // Only count horizontal swipes (ignore vertical scrolling)
        if (Math.abs(dx) < swipeThreshold || Math.abs(dy) > Math.abs(dx)) return;
        const sidebar = document.querySelector('.sidebar');
        if (dx > 0) {
            sidebar.classList.add('open');
        } else {
            sidebar.classList.remove('open');
        }
    }, { passive: true });

    map.on('load', async () => {
        // Find the index of the first symbol layer and road layer in the map style
        const layers = map.getStyle().layers;
        let firstSymbolId;
        let firstRoadId;

        for (const l of map.getStyle().layers)
        {  
            if (!firstSymbolId && l.type === 'symbol') firstSymbolId = l.id;
            if (!firstRoadId && l.type === 'line' && l.id.startsWith('highway_')) firstRoadId = l.id;
            if (firstRoadId && firstSymbolId) break;
        }

        // console.log('firstSymbolId', firstSymbolId);
        // console.log('firstRoadId', firstRoadId);

        ////////////////////////////////////////////
        //////////// Sources ///////////////////////
        ////////////////////////////////////////////

        // Add image sources for custom map icons

        // Traffic signal icon
        const signalImg = 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/2c/Twemoji2_1f6a6.svg/64px-Twemoji2_1f6a6.svg.png';
        await map.loadImage(signalImg).then(img => {
            const scale = Math.max(img.data.width, img.data.height) / 24;
            map.addImage('traffic-signal-img', img.data, {pixelRatio: scale});
        }, err => {
            throw err;
        });

        // Stop sign icon
        const stopSignImg = 'https://upload.wikimedia.org/wikipedia/commons/thumb/6/69/Stop_sign%28standard%29.svg/64px-Stop_sign%28standard%29.svg.png?20250111013546';
        await map.loadImage(stopSignImg).then(img => {
            const scale = Math.max(img.data.width, img.data.height) / 16;
            map.addImage('stop-sign-img', img.data, {pixelRatio: scale});
        }, err => {
            throw err;
        });

        // Bike route sign icon
        const bikeSignImg = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Dv11.png/64px-Dv11.png?20150105204918';
        await map.loadImage(bikeSignImg).then(img => {
            const scale = Math.max(img.data.width, img.data.height) / 16;
            map.addImage('bike-route-img', img.data, {pixelRatio: scale});
        }, err => {
            throw err;
        });


        // 3D terrain data. Currently disabled as it's not very good resolution, especially in downtown Portland. 

        // map.addSource('terrainSource', {type: 'raster-dem', url: 'https://tiles.mapterhorn.com/tilejson.json', maxzoom: 12});
        // map.setTerrain({source: 'terrainSource', exaggeration: 1.25});
        // map.addLayer({id: 'hillshadeLayer', type: 'hillshade', source: 'terrainSource'} /*, firstSymbolId */)

        // Alternate DEM source, DOGAMI LIDAR is higher quality but isn't in a format that can be natively 
        // used by MaplibreGL for 3D terrain and hillshade, so it's just a raster overlay
        /*
        new esrigl.ImageService('demSource', map, {
            url: 'https://gis.dogami.oregon.gov/arcgis/rest/services/lidar/DIGITAL_TERRAIN_MODEL_MOSAIC_HS/ImageServer',
        });

        map.addLayer({
            id: 'demLayer',
            type: 'raster',
            source: 'demSource',
            paint: {'raster-opacity': 0.25},
        }, 'building');
        */

        // Attribution string used for all PBOT data sources
        const pbotAttrib = '<a href="https://www.portlandmaps.com/">City of Portland GIS</a>';
        
        // PBOT high crash network
        map.addSource('pbot-high-crash-network-source', {
            type: 'geojson',
            data: 'https://www.portlandmaps.com/od/rest/services/COP_OpenData_Transportation/MapServer/209/query?f=geojson',
            attribution: pbotAttrib,
        });

        // PBOT recommended bike routes
        const routesService = new esrigl.DynamicMapService(
            'pbot-routes', 
            map, 
            {
                url: 'https://www.portlandmaps.com/arcgis/rest/services/Public/PBOT_RecommendedBicycleRoutes/MapServer',
                layers: [0, 4, 5],
            },
            {
                ...srcBoundOptions,
                attribution: pbotAttrib,
            },
        );

        // Portland Maps ortho imagery
        new esrigl.TiledMapService('pdx-orthos-src', map, 
            {
                url: 'https://www.portlandmaps.com/arcgis/rest/services/Public/Aerial_Photos_Summer_2025/MapServer',
            },
            {
                ...srcBoundOptions,
                maxzoom: 21,
                attribution: pbotAttrib,
            }
        );

        // ESRI World Imagery service
        new esrigl.TiledMapService('esri-imagery-src', map, 
            {
                url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer',
            },
            {
                maxzoom: 20,
                attribution: '<a href="https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer">ESRI</a>',
            },
        );

        // Ride With GPS public heatmap
        map.addSource('rwgps-heatmap-src', {
            type: 'raster',
            tiles: [
                'https://heatmap.ridewithgps.com/v2/map/default/global-23/{z}/{x}/{y}.png',
            ],
            tileSize: 256,
            attribution: '<a href="https://ridewithgps.com/heatmap">RideWithGPS</a>',
            maxzoom: 18,
        });
        
        // Alternate version of the pavement markings service
        /*
        const markingsService = new esrigl.DynamicMapService('pbot-markings', map, {
            url: 'https://www.portlandmaps.com/arcgis/rest/services/Public/Transportation/MapServer',
            layers: [61,47,48,49,50],
        });
        */
        
        // PBOT pavement markings service (includes curbs, islands, paint, etc.)
        const markingsService = new esrigl.DynamicMapService(
            'pbot-markings', 
            map, 
            {
                url: 'https://www.portlandmaps.com/arcgis/rest/services/Public/PBOT_Assets/MapServer',
                layers: [122,136,135],
            },
            {
                ...srcBoundOptions,
                // maxzoom: 21,
                attribution: pbotAttrib,
            }
        );
        
        // PBOT traffic signals
        const signalsMinZoom = 14;
        const signalsSrc = await new esrigl.FeatureService(
            'pbot-signals-source', 
            map, 
            {
                url: 'https://www.portlandmaps.com/arcgis/rest/services/Public/PBOT_Assets/MapServer/199',
                useVectorTiles: false,
                useBoundingBox: true,
            },
            {
                ...srcBoundOptions,
                minzoom: signalsMinZoom,
            },
        );

        // PBOT stop signs
        const signsMinZoom = 16;
        const stopSignsSource = await new esrigl.FeatureService(
            'pbot-stopsigns-source', 
            map, 
            {
                url: 'https://www.portlandmaps.com/arcgis/rest/services/Public/PBOT_Assets/MapServer/100',
                useVectorTiles: false,
                useBoundingBox: true,
                where: "SIGNCODE IN ('R1010','R1011')",
                outFields: 'rotation',
            },
            {
                ...srcBoundOptions,
                minzoom: signsMinZoom,
                attribution: pbotAttrib,
            },
        );

        // PBOT bike routing signs
        const bikeSignsSource = await new esrigl.FeatureService(
            'pbot-bikesigns-source', 
            map, 
            {
                url: 'https://www.portlandmaps.com/arcgis/rest/services/Public/PBOT_Assets/MapServer/102',
                useVectorTiles: false,
                useBoundingBox: true,
                where: "SIGNCODE LIKE 'S5%'",
                outFields: 'signcode,rotation',
            },
            {
                ...srcBoundOptions,
                // minzoom: signsMinZoom,
                minzoom: 12,
                attribution: pbotAttrib,
            },
        );



        // PDX Reporter data from webhookdb
        // Raw json format must be reshaped into GeoJSON for proper use as a map source
        const pdxReporterData = await fetch('https://api.webhookdb.com/v1/saved_queries/svq_23en3z2idq56ktlc2ivb4x6ri/run').then(r => r.json());
        let pdxReporterGeoData = {"type": "FeatureCollection", "features": []};
        pdxReporterData.rows.forEach(r => {
            const {geo_lat, geo_lng, ...properties} = pdxReporterData.headers.reduce((acc, cur, ix) => {
                acc[cur] = r[ix];
                return acc;
            }, {});
            
            const geometry = {
                "coordinates": [parseFloat(geo_lng), parseFloat(geo_lat)],
                "type": "Point"
            };

            const rowData = {geometry, properties, "type": "Feature"};
            pdxReporterGeoData.features.push(rowData);
        });
        
        map.addSource('pdx-reporter-src', {
            type: 'geojson',
            data: pdxReporterGeoData,
            attribution: '<a href="https://pdxreporter.webhookdb.com/">WebHookDB</a>',
        });

        ////////////////////////////////////////////
        //////////// Layers ////////////////////////
        ////////////////////////////////////////////

        const pavementLayer = 'pbot-markings-layer';
        map.addLayer({
            id: pavementLayer,
            type: 'raster',
            source: 'pbot-markings',
            minzoom: 17,
        }, firstSymbolId);

        
        const routesLayer = 'pbot-routes-layer';
        map.addLayer({
            id: routesLayer,
            type: 'raster',
            source: 'pbot-routes',
            paint: {
                'raster-opacity': 0.75,
            },
        }, firstSymbolId);


        const crashLayer = 'pbot-high-crash-network';
        map.addLayer({
            id: crashLayer,
            source: 'pbot-high-crash-network-source',
            type: 'line',
            // paint: {"line-opacity": 0.5, "line-color": "rgba(251, 0, 255, 1)", "line-width": 3, "line-dasharray": [0.5, 0.5]},
            paint: {
                "line-opacity": 0.5, "line-color": "rgba(255, 0, 191, 1)", "line-dasharray": [0.5, 0.5], "line-gap-width": ["interpolate", ["exponential", 1.3],["zoom"],10,3,20,25],"line-width": ["interpolate",["exponential", 1.3],["zoom"],10,1,20,10],
            },
        }, firstSymbolId);

        const pdxOrthoLayer = 'pdx-ortho-layer';
        map.addLayer({
            id: pdxOrthoLayer, 
            type: 'raster', 
            source: 'pdx-orthos-src',
        // }, firstRoadId);
        }, routesLayer);

        const esriImgLayer = 'esri-ortho-layer';
        map.addLayer({
            id: esriImgLayer,
            type: 'raster',
            source: 'esri-imagery-src',
        // }, firstRoadId);
        }, routesLayer);

        const rwgpsLayer = 'rwgps-heatmap-layer';
        map.addLayer({
            id: rwgpsLayer, 
            type: 'raster', 
            source: 'rwgps-heatmap-src', 
            paint: {'raster-opacity': 0.8}
        }, firstSymbolId);
        
        const pdxReporterLayer = 'pdx-reporter-points';
        map.addLayer({
            id: pdxReporterLayer, 
            type: 'circle', 
            source: 'pdx-reporter-src',
            paint: {
                "circle-color": [
                    "match",
                    ["get", "status"],
                    "Closed",
                    "green",
                    "Referred",
                    "purple",
                    "Work In Progress",
                    "gold",
                    "#f23c0a"
                ],
                "circle-radius": {
                    "stops": [[12, 4], [14, 8]],
                    "type": "exponential"
                },
                "circle-stroke-width": 0.1
            },
            minzoom: 12,
        });

        const signalsLayer = 'pbot-signals-layer';
        map.addLayer({
            id: signalsLayer,
            type: 'symbol',
            source: 'pbot-signals-source',
            layout: {
                'icon-image': 'traffic-signal-img',
                'icon-size': 1,
            },
            paint: {
                'icon-opacity': 0.6,
            },
            minzoom: signalsMinZoom,
        });

        const stopSignLayer = 'pbot-stopsigns-layer';
        map.addLayer({
            id: stopSignLayer,
            type: 'symbol',
            source: 'pbot-stopsigns-source',
            layout: {
                'icon-image': 'stop-sign-img',
                'icon-size': [
                    'interpolate',
                    ['exponential', 2],
                    ['zoom'],
                    16, 0.8,
                    22, 3,
                ],
                'icon-rotate': ["-", 90, ['get', 'Rotation']],
                'icon-rotation-alignment': 'map',
            },
            paint: {
                'icon-opacity': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    16, 0.5,
                    22, 1.0,
                ],
            },
            minzoom: signsMinZoom,
        });

        const bikeSignLayer = 'pbot-bikesigns-layer';
        map.addLayer({
            id: bikeSignLayer, 
            type: 'symbol', 
            source: 'pbot-bikesigns-source',
            layout: {
                'icon-image': 'bike-route-img',
                'icon-size': 1,
                'icon-rotate': ["-", 90, ['get', 'Rotation']],
                'icon-rotation-alignment': 'map',
                'icon-overlap': 'always',
            },
            // minzoom: signsMinZoom,
            minzoom: 14,
        });


        ////////////////////////////////////////////
        //////////// Map Interactivity /////////////
        ////////////////////////////////////////////

        // PDX Reporter info panel (fixed bottom-right)
        const reporterPanel = document.createElement('div');
        reporterPanel.className = 'pdx-reporter-panel';
        document.body.appendChild(reporterPanel);

        let currentHoveredReportCoords = undefined;
        let pinnedReportEntryId = null;

        function reporterPanelHTML(properties, pinned) {
            return `
                ${pinned ? '<button class="reporter-panel-close" aria-label="Close">&times;</button>' : ''}
                <h2>${properties.title}</h2>
                <p><strong>Category:</strong> ${properties.category}</p>
                <p><strong>Status:</strong> ${properties.status}</p>
                <p>${properties.address}</p>
                <p>${properties.published}</p>
                <p>${properties.comment}</p>
            `;
        }

        function unpinReporterPanel() {
            pinnedReportEntryId = null;
            highlightReport(null);
            reporterPanel.classList.remove('visible', 'pinned');
        }

        map.on('mousemove', pdxReporterLayer, (e) => {
            const featureCoordinates = e.features[0].geometry.coordinates.toString();
            if (currentHoveredReportCoords !== featureCoordinates) {
                currentHoveredReportCoords = featureCoordinates;
                map.getCanvas().style.cursor = 'pointer';

                if (!pinnedReportEntryId) {
                    reporterPanel.innerHTML = reporterPanelHTML(e.features[0].properties, false);
                    reporterPanel.classList.add('visible');
                }
            }
        });

        map.on('mouseleave', pdxReporterLayer, () => {
            currentHoveredReportCoords = undefined;
            map.getCanvas().style.cursor = '';
            if (!pinnedReportEntryId) {
                reporterPanel.classList.remove('visible');
            }
        });

        // Click a reporter circle → pin the panel and show highlight ring
        map.on('click', pdxReporterLayer, (e) => {
            if (!e.features.length) return;
            const properties = e.features[0].properties;
            const entryId = properties.entry_id;

            pinnedReportEntryId = entryId;
            highlightReport(entryId);
            reporterPanel.innerHTML = reporterPanelHTML(properties, true);
            reporterPanel.querySelector('.reporter-panel-close').addEventListener('click', unpinReporterPanel);
            reporterPanel.classList.add('visible', 'pinned');
        });

        // Click elsewhere on the map → unpin
        map.on('click', (e) => {
            if (!pinnedReportEntryId) return;
            // Check if the click was on a reporter feature
            const features = map.queryRenderedFeatures(e.point, { layers: [pdxReporterLayer] });
            if (features.length === 0) {
                pinnedReportEntryId = null;
                highlightReport(null);
                reporterPanel.classList.remove('visible', 'pinned');
            }
        });

        // PBOT bike route guidance signs pop-ups
        // Pop-up displays when hovered, stays open and zooms in to perspective facing the sign when clicked

        const routePopup = new maplibregl.Popup({closeButton: true, closeOnClick: false, closeOnMove: false});
        let hasLeftAfterClosing = true;
        let currentHoveredSignCoords = undefined;
        let currentClickedSignCoords = undefined;
        let pitchBearingBeforeZoom = [0, 0];

        // Reset camera angle when exiting pop-up if camera hasn't been moved since zooming into the sign
        routePopup.on('close', (e) => {
            if (!currentHoveredSignCoords && !pitchBearingBeforeZoom.every(Boolean)) {
                map.easeTo({
                    bearing: 0,
                    pitch: 0,
                });
            }
        });

        // Detect when user pitches or rotates camera, so camera will stay at new position when closing popup
        map.on('pitchend', (e) => {
            if (e.originalEvent) {
                pitchBearingBeforeZoom = [map.getPitch(), map.getBearing()];
            }
        });
        map.on('rotateend', (e) => {
            if (e.originalEvent) {
                pitchBearingBeforeZoom = [map.getPitch(), map.getBearing()];
            }
        });        

        // Route sign hover logic: display the popup with the current sign code's image
        // Hovering over a new sign when an existing one was clicked into clears the "clicked" state
        map.on('mousemove', 'pbot-bikesigns-layer', (e) => {
            map.getCanvas().style.cursor = 'pointer';

            const featureCoordinates = e.features[0].geometry.coordinates.toString();
            if (hasLeftAfterClosing && currentHoveredSignCoords !== featureCoordinates) {
                currentHoveredSignCoords = featureCoordinates;
                if (currentClickedSignCoords !== featureCoordinates) {
                    currentClickedSignCoords = undefined;
                }

                const coordinates = e.features[0].geometry.coordinates.slice();
                const signCode = e.features[0].properties.SignCode;
                const img = new Image();
                img.src = `https://pbotapps.blob.core.windows.net/sign-library/${signCode}%40128.png`;
                routePopup.setLngLat(coordinates).setDOMContent(img).addTo(map);
            }
        });

        // If a route sign is hovered only, close when mouse leaves (hover ends)
        // If the sign was clicked on, leave it open, but track it's no longer hovered
        map.on('mouseleave', 'pbot-bikesigns-layer', (e) => {
            if (!currentClickedSignCoords) {
                routePopup.remove();
            }
            map.getCanvas().style.cursor = '';
            hasLeftAfterClosing = true;
            currentHoveredSignCoords = undefined;
        });

        // If a route sign is clocked on, leave it open, and zoom in to its position
        // If clicked again, close the pop-up
        map.on('click', 'pbot-bikesigns-layer', (e) => {
            const clickedFeature = e.features[0];
            const clickedFeatureCoordinates = clickedFeature.geometry.coordinates.toString();
            if (currentClickedSignCoords === clickedFeatureCoordinates) {
                // close it
                console.log('closing pop-up');
                currentClickedSignCoords = undefined;
                currentHoveredSignCoords = undefined;
                routePopup.remove();
                hasLeftAfterClosing = false;
                curPitchBearing = [map.getPitch(), map.getBearing()];

            } else {
                // adjust the map
                pitchBearingBeforeZoom = [map.getPitch(), map.getBearing()];
                currentClickedSignCoords = clickedFeatureCoordinates;
                const bearing = -1 * (clickedFeature.properties.Rotation) + 90;
                map.easeTo({
                    center: clickedFeature.geometry.coordinates,
                    zoom: 19.5,
                    pitch: 60,
                    bearing,
                });
            }
        });


        ////////////////////////////////////////////
        //////////// Map legends ///////////////////
        ////////////////////////////////////////////

        // Common SVG shapes to be used for custom legend icons
        const lineSvgData = "PHN2ZyB2aWV3Qm94PSIwIDAgMjAgMjAiIHByZXNlcnZlQXNwZWN0UmF0aW89InhNaWRZTWlkIG1lZXQiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGxpbmUgeDE9IjAiIHkxPSIxMCIgeDI9IjIwIiB5Mj0iMTAiPjwvbGluZT48L3N2Zz4=";
        const doubleLineSvgData = "PHN2ZyB2aWV3Qm94PSIwIDAgMjAgMjAiIHByZXNlcnZlQXNwZWN0UmF0aW89InhNaWRZTWlkIG1lZXQiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGxpbmUgeDE9IjAiIHkxPSI1IiB4Mj0iMjAiIHkyPSI1Ij48L2xpbmU+PGxpbmUgeDE9IjAiIHkxPSIxNSIgeDI9IjIwIiB5Mj0iMTUiPjwvbGluZT48L3N2Zz4=";
        const circleSvgData = "PHN2ZyB2aWV3Qm94PSIwIDAgMjAgMjAiIHByZXNlcnZlQXNwZWN0UmF0aW89InhNaWRZTWlkIG1lZXQiPjxjaXJjbGUgY3g9IjEwIiBjeT0iMTAiIHI9IjEwIiAvPjwvc3ZnPg==";


        // Legend for PBOT recommended bike routes layer must be generated from the feature server,
        // as the layer is rendered fully server-side
        const rtLayerConfig = {
            id: routesLayer,
            visible: true,
            title: 'PBOT Recommended Bicycle Routes',
            showCheckbox: true,
            icons: [],
        };
        const rtLegend = await routesService.generateLegend();
        const rtLegendLayers = [4];
        rtLegend.forEach((layer) => {
            if (rtLegendLayers.includes(layer.layerId)) {
                layer.legend.forEach((l) => {
                    rtLayerConfig.icons.push({
                        label: l.label,
                        element: 'img',
                        content: `data:${l.contentType};base64,${l.imageData}`,
                    });
                });
            }
        });
        

        // Legend config is built manually to control labels and styling for clarity
        // If "showCheckbox" is enabled or "visible" is disabled, "id" must match a layer,
        // and will be used to toggle the layer visibility
        // Layer title is required and is always shown. Layer may optionally contain icons.
        // Checkbox is only shown at the layer level, and toggles everything on/off for that layer. 
        // Icons can be an img or svg, if svg styling can be applied. 
        const layerConfig = [
            {
                id: 'traffic-signals-pseudo-layer',
                title: 'Signs & Signals',
                icons: [{
                    label: 'Bike Direction Sign',
                    element: 'img',
                    content: bikeSignImg,
                }, {
                    label: 'Stop Signs',
                    element: 'img',
                    content: stopSignImg,
                }, {
                    label: 'Traffic Signals',
                    element: 'img',
                    content: signalImg,
                }],
            }, 
            {
                id: crashLayer,
                visible: true,
                title: 'High Crash Network',
                showCheckbox: true,
                icons: [{
                    label: 'High Crash Network',
                    element: 'svg',
                    content: doubleLineSvgData,
                    style: {
                        'stroke': 'magenta',
                        'stroke-dasharray': '1.5 1.5',
                        'stroke-linecap': 'butt',
                        'stroke-width': 2,
                    },
                }],
            },
            rtLayerConfig,
            {
                id: pdxReporterLayer,
                visible: false,
                title: 'Recent PDX Reporter Issues',
                showCheckbox: true,
                icons: [
                    {
                        label: 'Open Issue',
                        element: 'svg',
                        content: circleSvgData,
                        style: {'fill': '#f23c0a'},
                    },
                    {
                        label: 'Closed Issue',
                        element: 'svg',
                        content: circleSvgData,
                        style: {'fill': 'green'},
                    },
                    {
                        label: 'Issue Referred',
                        element: 'svg',
                        content: circleSvgData,
                        style: {'fill': 'purple'},
                    },
                    {
                        label: 'Issue in Progress',
                        element: 'svg',
                        content: circleSvgData,
                        style: {'fill': 'gold'},
                    },
                ],
            },
            {
                id: pdxOrthoLayer,
                visible: false,
                title: 'PortlandMaps Aerial Images 2025',
                showCheckbox: true,
                icons: [],
            },
            {
                id: esriImgLayer,
                visible: false,
                title: 'ESRI World Imagery Service',
                showCheckbox: true,
                icons: [],
            },
            {
                id: pavementLayer,
                visible: false,
                title: 'PBOT Pavement Markings',
                showCheckbox: true,
                icons: [],
            },
            {
                id: rwgpsLayer,
                visible: false,
                title: 'RideWithGPS Heatmap',
                showCheckbox: true,
                icons: [{
                    label: 'Heatmap',
                    element: 'svg',
                    content: lineSvgData,
                    style: {
                        'stroke': '#ff00007d',
                        'stroke-width': 3,
                        'filter': 'drop-shadow(0px 0px 2px red)',
                    },
                }],
            }
        ];

        const legend = document.querySelector('.sidebar .legend_main_layers');
        generateLegend(map, legend, layerConfig);

        // Highlight ring layer for selected reporter circle
        const highlightLayer = 'pdx-reporter-highlight';
        map.addLayer({
            id: highlightLayer,
            type: 'circle',
            source: 'pdx-reporter-src',
            paint: {
                "circle-radius": {
                    "stops": [[12, 10], [14, 16]],
                    "type": "exponential"
                },
                "circle-color": "transparent",
                "circle-stroke-width": 3,
                "circle-stroke-color": "#0074d9",
            },
            filter: ["==", ["get", "entry_id"], ""],
        });

        function highlightReport(entryId) {
            if (entryId) {
                map.setFilter(highlightLayer, ["==", ["get", "entry_id"], entryId]);
            } else {
                map.setFilter(highlightLayer, ["==", ["get", "entry_id"], ""]);
            }
        }

        // Reports viewer: tab switching, rendering, filtering
        initReportsViewer(pdxReporterGeoData, map, highlightReport, highlightLayer);

        // Projects (CIP) viewer
        initProjectsViewer(map);

        // Demographics (Census ACS) viewer
        initDemographicsViewer(map);

        // Fetching and applying the dynamic layers takes a moment, so we do this last
        const markingsDynamicLayers = await fetch('data/pbot-assets-dynamic-layers.json').then(r => r.json());
        markingsService.setDynamicLayers(markingsDynamicLayers);
    });
});


function generateLegend(map, container, layerConfig) {
    layerConfig.forEach(layer => {
        // Create containers
        const layerLi = document.createElement('li');
        const layerDiv = document.createElement('div');
        const layerTitle = document.createElement('div');
        const iconsList = document.createElement('ul');

        // Configure containers
        layerLi.classList.add('layer');
        layerLi.classList.add(layer.id);
        layerDiv.classList.add('layerInfo');
        layerTitle.classList.add('layerTitle');
        iconsList.classList.add('icons');
        
        // Add containers
        container.appendChild(layerLi);
        layerLi.appendChild(layerDiv);   
        
        // Used to toggle visibility of icons
        const hideClass = 'hide-icons';

        // Configure checkbox
        let layerCheckbox;

        if (layer.showCheckbox) {
            layerCheckbox = document.createElement('input');
            layerCheckbox.type = 'checkbox';
            if (layer.visible) {
                layerCheckbox.checked = layer.visible;
            } else {
                iconsList.classList.add(hideClass);
            }
            layerDiv.appendChild(layerCheckbox);
            map.setLayoutProperty(layer.id, 'visibility', layer.visible ? 'visible' : 'none');
            layerCheckbox.addEventListener('change', (e) => {
                // console.log('checkbox changed', e.target.checked, e);
                const checked = e.target.checked;
                // console.log(`toggling layer "${layer.id}" to ${checked}`);
                map.setLayoutProperty(layer.id, 'visibility', checked ? 'visible' : 'none');
                if (!checked) {
                    iconsList.classList.add(hideClass);
                }
            });
        }

        // Add content
        layerDiv.appendChild(layerTitle);
        layerTitle.innerText = layer.title;

        // Configure icons
        const hasIcons = layer.icons?.length;
        if (hasIcons) {
            layerLi.appendChild(iconsList);
            layer.icons.forEach(icon => generateIcon(icon, iconsList));
        }

        // Handle click to collapse details
        layerTitle.addEventListener('click', (e) => {
            if (hasIcons) {
                if (iconsList.classList.contains(hideClass)) {
                    iconsList.classList.remove(hideClass);
                    if (layerCheckbox && !layerCheckbox.checked) layerCheckbox.click();
                } else {
                    iconsList.classList.add(hideClass);
                }
            } else if (layerCheckbox) {
                // layerCheckbox.checked = !layerCheckbox.checked;
                layerCheckbox.click();
            }
        });
    });
}

function generateIcon(icon, container) {
    // Create elements
    const iconItem = document.createElement('li');
    const imgDiv = document.createElement('div');
    const labelDiv = document.createElement('div');
    
    // Configure label
    labelDiv.innerText = icon.label;
    labelDiv.classList.add('iconlabel');

    // Configure image
    imgDiv.classList.add('iconwrapper');

    let imgElement;
    if (icon.element == 'svg' && icon.content) {
        const tmp = document.createElement('template');
        tmp.innerHTML = atob(icon.content);
        imgElement = tmp.content.firstChild;
    } else if (icon.element == 'img' && icon.content) {
        imgElement = new Image();
        imgElement.src = icon.content;

        /*
        if (icon.content.startsWith('mapImage::')) {
            const imgData = map.getImage(icon.content.split('mapImage::')[1]);
            imgElement.src = URL.createObjectURL(new Blob([imgData.data.data.buffer]));
        } else {
            imgElement.src = icon.content;
            imgElement.src = icon.content;
        }
        */
    } else {
        console.error('unrecognized icon config:', icon);
    }

    if (imgElement) {
        imgDiv.appendChild(imgElement);
        Object.entries(icon.style || {}).forEach(([k, v]) => 
            imgElement.style.setProperty(k, v)
        );
    }

    // Add items
    container.appendChild(iconItem);
    iconItem.appendChild(imgDiv);
    iconItem.appendChild(labelDiv);
}

function initReportsViewer(geoData, map, highlightReport, highlightLayer) {
    const pdxReporterLayer = 'pdx-reporter-points';
    const tabs = document.querySelectorAll('.tab-bar .tab');
    const reportsEl = document.getElementById('reports-viewer');
    const sidebar = document.querySelector('.sidebar');
    const hamburger = document.querySelector('.hamburger');
    const reportsList = document.querySelector('.reports-list');
    // Desktop filters
    const filterCategory = document.getElementById('filter-category');
    const filterStatus = document.getElementById('filter-status');
    const filterDateFrom = document.getElementById('filter-date-from');
    const filterDateTo = document.getElementById('filter-date-to');

    // Mobile filters
    const mFilterCategory = document.getElementById('m-filter-category');
    const mFilterStatus = document.getElementById('m-filter-status');
    const mFilterDateFrom = document.getElementById('m-filter-date-from');
    const mFilterDateTo = document.getElementById('m-filter-date-to');

    // Sync mobile → desktop and re-render
    function syncMobileToDesktop() {
        filterCategory.value = mFilterCategory.value;
        filterStatus.value = mFilterStatus.value;
        filterDateFrom.value = mFilterDateFrom.value;
        filterDateTo.value = mFilterDateTo.value;
        renderReports();
    }

    // Sync desktop → mobile
    function syncDesktopToMobile() {
        mFilterCategory.value = filterCategory.value;
        mFilterStatus.value = filterStatus.value;
        mFilterDateFrom.value = filterDateFrom.value;
        mFilterDateTo.value = filterDateTo.value;
    }

    [mFilterCategory, mFilterStatus, mFilterDateFrom, mFilterDateTo].forEach(el => {
        el.addEventListener('change', syncMobileToDesktop);
    });

    let reportsActive = false;
    let savedLayerVisibility = {};
    let popup = new maplibregl.Popup({closeOnClick: true, offset: 8});

    // Mobile filter toggle
    const filterToggle = document.querySelector('.reports-filter-toggle');
    const mobileFiltersOverlay = document.querySelector('.mobile-filters-overlay');
    filterToggle.addEventListener('click', () => {
        mobileFiltersOverlay.classList.toggle('open');
        filterToggle.classList.toggle('active');
    });

    // Click a reporter circle on the map → highlight and scroll to matching card (reports mode)
    map.on('click', pdxReporterLayer, (e) => {
        if (!reportsActive || !e.features.length) return;
        const entryId = e.features[0].properties.entry_id;
        if (!entryId) return;

        highlightReport(entryId);

        const card = reportsList.querySelector(`.report-card[data-id="${entryId}"]`);
        if (card) {
            reportsList.querySelectorAll('.report-card').forEach(c => c.classList.remove('selected'));
            card.classList.add('selected');
            card.scrollIntoView({behavior: 'smooth', block: 'nearest'});
        }
    });

    // Populate category filter from unique categories in data
    const categories = [...new Set(
        geoData.features.map(f => f.properties.category).filter(Boolean)
    )].sort();
    categories.forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = cat;
        filterCategory.appendChild(opt);

        const mOpt = opt.cloneNode(true);
        mFilterCategory.appendChild(mOpt);
    });

    // Tab switching
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');

            if (tab.dataset.tab === 'reports') {
                reportsActive = true;
                sidebar.style.display = 'none';
                hamburger.classList.add('hide-for-reports');
                filterToggle.classList.add('visible');
                reportsEl.classList.remove('hidden');

                // Hide all layers except the reporter layer and base map
                hideNonReporterLayers(map, pdxReporterLayer);

                // Ensure reports layer is visible
                map.setLayoutProperty(pdxReporterLayer, 'visibility', 'visible');

                // Remove minzoom so reporter dots are visible at all zoom levels
                map.setLayerZoomRange(pdxReporterLayer, 0, 24);
                map.setLayerZoomRange(highlightLayer, 0, 24);

                renderReports();
                map.resize();
            } else {
                reportsActive = false;
                reportsEl.classList.add('hidden');
                sidebar.style.display = '';
                hamburger.classList.remove('hide-for-reports');
                filterToggle.classList.remove('visible', 'active');
                mobileFiltersOverlay.classList.remove('open');

                // Clear reports highlight (bike map click handler manages its own)
                highlightReport(null);

                // Ensure reports layer is disabled
                map.setLayoutProperty(pdxReporterLayer, 'visibility', 'none');

                // Restore all layers
                restoreLayerVisibility(map);

                // Restore original minzoom
                map.setLayerZoomRange(pdxReporterLayer, 12, 24);
                map.setLayerZoomRange(highlightLayer, 12, 24);

                // Clear any filter on reporter layer
                map.setFilter(pdxReporterLayer, null);

                map.resize();
            }
        });
    });

    // Desktop filter change handlers
    [filterCategory, filterStatus, filterDateFrom, filterDateTo].forEach(el => {
        el.addEventListener('change', () => {
            syncDesktopToMobile();
            renderReports();
        });
    });

    function hideNonReporterLayers(map, keepLayer) {
        savedLayerVisibility = {};
        map.getStyle().layers.forEach(layer => {
          // Keep base map layers (from the style's own sources) and the reporter layer
          if (layer.id === keepLayer || layer.id === highlightLayer) return;
          if (layer.source === 'openmaptiles' || layer.source === 'ne2_shaded' || !layer.source) return;
          const vis = map.getLayoutProperty(layer.id, 'visibility');
          savedLayerVisibility[layer.id] = vis;
          if (vis !== 'none') {
            map.setLayoutProperty(layer.id, 'visibility', 'none');
          }
        });
    }

    function restoreLayerVisibility(map) {
        for (const [layerId, vis] of Object.entries(savedLayerVisibility)) {
            map.setLayoutProperty(layerId, 'visibility', vis);
        }
        savedLayerVisibility = {};
    }

    function getFilteredFeatures() {
        return geoData.features.filter(f => {
            const props = f.properties;

            if (filterCategory.value && props.category !== filterCategory.value) return false;

            if (filterStatus.value === 'Open' && props.status === 'Closed') return false;
            if (filterStatus.value === 'Closed' && props.status !== 'Closed') return false;

            if (filterDateFrom.value || filterDateTo.value) {
                const published = props.published ? new Date(props.published) : null;
                if (!published) return false;
                if (filterDateFrom.value && published < new Date(filterDateFrom.value)) return false;
                if (filterDateTo.value && published > new Date(filterDateTo.value + 'T23:59:59')) return false;
            }

            return true;
        });
    }

    function buildMapFilter() {
        const conditions = [];

        if (filterCategory.value) {
            conditions.push(["==", ["get", "category"], filterCategory.value]);
        }

        if (filterStatus.value === 'Open') {
            conditions.push(["!=", ["get", "status"], "Closed"]);
        } else if (filterStatus.value === 'Closed') {
            conditions.push(["==", ["get", "status"], "Closed"]);
        }

        if (filterDateFrom.value) {
            conditions.push([">=", ["get", "published"], filterDateFrom.value]);
        }
        if (filterDateTo.value) {
            conditions.push(["<=", ["get", "published"], filterDateTo.value + 'T23:59:59']);
        }

        if (conditions.length === 0) return null;
        if (conditions.length === 1) return conditions[0];
        return ["all", ...conditions];
    }

    function statusClass(status) {
        if (status === 'Closed') return 'closed';
        if (status === 'Referred') return 'referred';
        if (status === 'Work In Progress') return 'wip';
        return 'open';
    }

    function renderReports() {
        const features = getFilteredFeatures();

        // Apply matching filter to the existing map layer
        map.setFilter(pdxReporterLayer, buildMapFilter());

        // Sort by date descending
        features.sort((a, b) => {
            const da = a.properties.published ? new Date(a.properties.published) : 0;
            const db = b.properties.published ? new Date(b.properties.published) : 0;
            return db - da;
        });

        reportsList.innerHTML = features.map((f, i) => {
            const p = f.properties;
            const sc = statusClass(p.status);
            const dateStr = p.published ? new Date(p.published).toLocaleDateString() : '';
            const hasDescription = p.comment && p.comment.trim();
            const descriptionHtml = hasDescription
                ? `<button class="expand-btn"><span class="chevron">&#9654;</span> Details</button>
                   <div class="report-description">${p.comment}</div>`
                : '';
            return `
                <div class="report-card status-${sc}" data-id="${p.entry_id || ''}" data-lng="${f.geometry.coordinates[0]}" data-lat="${f.geometry.coordinates[1]}">
                    <h3>${p.title || 'Untitled'}</h3>
                    <div class="report-meta">
                        <span class="status-badge ${sc}">${p.status || 'Open'}</span>
                        <span>${p.category || ''}</span>
                        <span>${p.address || ''}</span>
                        <span>${dateStr}</span>
                    </div>
                    ${descriptionHtml}
                </div>
            `;
        }).join('');

        if (features.length === 0) {
            reportsList.innerHTML = '<p style="padding: 20px; text-align: center; color: #888;">No reports match the current filters.</p>';
            return;
        }

        // Attach click handlers to cards
        reportsList.querySelectorAll('.report-card').forEach(card => {
            card.addEventListener('click', () => {
                const lng = parseFloat(card.dataset.lng);
                const lat = parseFloat(card.dataset.lat);

                reportsList.querySelectorAll('.report-card').forEach(c => c.classList.remove('selected'));
                card.classList.add('selected');
                highlightReport(card.dataset.id);

                if (!isNaN(lng) && !isNaN(lat)) {
                    map.flyTo({center: [lng, lat], zoom: 16});
                    popup
                        .setLngLat([lng, lat])
                        .setHTML(`<strong>${card.querySelector('h3').textContent}</strong>`)
                        .addTo(map);
                }
            });

            const expandBtn = card.querySelector('.expand-btn');
            if (expandBtn) {
                expandBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    card.classList.toggle('expanded');
                });
            }
        });
    }
}

function initProjectsViewer(map) {
    const CIP_BASE = 'https://www.portlandmaps.com/od/rest/services/COP_OpenData_CityProjects/MapServer';
    const LAYER_NUMS = [43, 44, 45]; // points, lines, polys
    const SRC_IDS = ['cip-points-src', 'cip-lines-src', 'cip-polys-src'];
    const LAYER_IDS = ['cip-polys-layer', 'cip-lines-layer', 'cip-points-layer'];

    const tabs = document.querySelectorAll('.tab-bar .tab');
    const projectsEl = document.getElementById('projects-viewer');
    const sidebar = document.querySelector('.sidebar');
    const hamburger = document.querySelector('.hamburger');
    const projectsList = document.querySelector('.projects-list');
    // Desktop filters
    const filterPhase = document.getElementById('filter-phase');
    const filterProgram = document.getElementById('filter-program');
    const filterBureau = document.getElementById('filter-bureau');
    const filterStatus = document.getElementById('filter-project-status');

    // Mobile filters
    const mFilterPhase = document.getElementById('m-filter-phase');
    const mFilterProgram = document.getElementById('m-filter-program');
    const mFilterBureau = document.getElementById('m-filter-bureau');
    const mFilterStatus = document.getElementById('m-filter-project-status');

    // Mobile filter toggle
    const projFilterToggle = document.querySelector('.projects-filter-toggle');
    const mobileProjectsOverlay = document.querySelector('.mobile-projects-overlay');

    projFilterToggle.addEventListener('click', () => {
        mobileProjectsOverlay.classList.toggle('open');
        projFilterToggle.classList.toggle('active');
    });

    function syncMobileToDesktop() {
        filterPhase.value = mFilterPhase.value;
        filterProgram.value = mFilterProgram.value;
        filterBureau.value = mFilterBureau.value;
        filterStatus.value = mFilterStatus.value;
        renderProjects();
    }

    function syncDesktopToMobile() {
        mFilterPhase.value = filterPhase.value;
        mFilterProgram.value = filterProgram.value;
        mFilterBureau.value = filterBureau.value;
        mFilterStatus.value = filterStatus.value;
    }

    [mFilterPhase, mFilterProgram, mFilterBureau, mFilterStatus].forEach(el => {
        el.addEventListener('change', syncMobileToDesktop);
    });

    let projectsActive = false;
    let allFeatures = [];
    let dataLoaded = false;
    let savedLayerVisibility = {};
    let popup = new maplibregl.Popup({closeOnClick: true, offset: 8});

    const phaseColorExpr = [
        'match', ['get', 'Phase'],
        'Construction', '#e67e22',
        'Engineering & Design', '#3498db',
        'Planning', '#7f8c8d',
        '#999'
    ];

    // Project info panel (fixed bottom-right)
    const projectPanel = document.createElement('div');
    projectPanel.className = 'project-viewer-panel';
    document.body.appendChild(projectPanel);

    let pinnedProjectId = null;

    function projectPanelHTML(p, pinned) {
        const pc = phaseClass(p.Phase);
        const cost = formatCost(p.Estimated_Total_Project_Cost);
        return `
            ${pinned ? '<button class="project-panel-close" aria-label="Close">&times;</button>' : ''}
            <span class="project-panel-phase ${pc}">${p.Phase || 'Unknown'}</span>
            <h2>${p.Project_Name || 'Untitled'}</h2>
            ${p.Program ? `<p><strong>Program:</strong> ${p.Program}</p>` : ''}
            ${p.Bureau_Name ? `<p><strong>Bureau:</strong> ${p.Bureau_Name}</p>` : ''}
            ${p.Status ? `<p><strong>Status:</strong> ${p.Status}</p>` : ''}
            ${cost ? `<p><strong>Cost:</strong> ${cost}</p>` : ''}
            ${p.Project_Description ? `<p>${p.Project_Description}</p>` : ''}
            ${p.URL ? `<a class="project-panel-link" href="${p.URL}" target="_blank" rel="noopener">More info &rarr;</a>` : ''}
        `;
    }

    function unpinProjectPanel() {
        pinnedProjectId = null;
        projectPanel.classList.remove('visible', 'pinned');
    }

    async function fetchAllGeoJSON(layerNum) {
        const features = [];
        let offset = 0;
        const limit = 1000;
        while (true) {
            const url = `${CIP_BASE}/${layerNum}/query?where=1%3D1&outFields=*&f=geojson&resultOffset=${offset}&resultRecordCount=${limit}`;
            const resp = await fetch(url);
            const data = await resp.json();
            if (data.features) features.push(...data.features);
            if (!data.exceededTransferLimit) break;
            offset += limit;
        }
        return features;
    }

    async function loadData() {
        if (dataLoaded) return;
        projectsList.innerHTML = '<p style="padding: 20px; text-align: center; color: #888;">Loading projects...</p>';

        const [pointFeatures, lineFeatures, polyFeatures] = await Promise.all(
            LAYER_NUMS.map(n => fetchAllGeoJSON(n))
        );

        // Add sources
        map.addSource(SRC_IDS[0], {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: pointFeatures }
        });
        map.addSource(SRC_IDS[1], {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: lineFeatures }
        });
        map.addSource(SRC_IDS[2], {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: polyFeatures }
        });

        // Add layers (polys first so they render below)
        map.addLayer({
            id: 'cip-polys-layer',
            type: 'fill',
            source: SRC_IDS[2],
            layout: { visibility: 'none' },
            paint: {
                'fill-color': phaseColorExpr,
                'fill-opacity': 0.3
            }
        });

        map.addLayer({
            id: 'cip-lines-layer',
            type: 'line',
            source: SRC_IDS[1],
            layout: { visibility: 'none' },
            paint: {
                'line-color': phaseColorExpr,
                'line-width': 3
            }
        });

        map.addLayer({
            id: 'cip-points-layer',
            type: 'circle',
            source: SRC_IDS[0],
            layout: { visibility: 'none' },
            paint: {
                'circle-color': phaseColorExpr,
                'circle-radius': 6,
                'circle-stroke-color': '#fff',
                'circle-stroke-width': 1.5
            }
        });

        allFeatures = [...pointFeatures, ...lineFeatures, ...polyFeatures];

        // Map click on project features → scroll to card (desktop) + pin panel
        LAYER_IDS.forEach(layerId => {
            map.on('click', layerId, (e) => {
                if (!e.features.length) return;
                const properties = e.features[0].properties;
                const projId = properties.Project_Number_SAP;

                // Pin the info panel
                pinnedProjectId = projId;
                projectPanel.innerHTML = projectPanelHTML(properties, true);
                projectPanel.querySelector('.project-panel-close').addEventListener('click', unpinProjectPanel);
                projectPanel.classList.add('visible', 'pinned');

                // Scroll to card in sidebar (desktop, projects tab only)
                if (projectsActive && projId) {
                    const card = projectsList.querySelector(`.project-card[data-id="${projId}"]`);
                    if (card) {
                        projectsList.querySelectorAll('.project-card').forEach(c => c.classList.remove('selected'));
                        card.classList.add('selected');
                        card.scrollIntoView({behavior: 'smooth', block: 'nearest'});
                    }
                }
            });

            // Hover → show panel (desktop only, not pinned)
            map.on('mousemove', layerId, (e) => {
                if (!e.features.length) return;
                map.getCanvas().style.cursor = 'pointer';
                if (!pinnedProjectId) {
                    projectPanel.innerHTML = projectPanelHTML(e.features[0].properties, false);
                    projectPanel.classList.add('visible');
                }
            });

            map.on('mouseleave', layerId, () => {
                map.getCanvas().style.cursor = '';
                if (!pinnedProjectId) {
                    projectPanel.classList.remove('visible');
                }
            });
        });

        // Click elsewhere on map → unpin project panel
        map.on('click', (e) => {
            if (!pinnedProjectId) return;
            const features = map.queryRenderedFeatures(e.point, { layers: LAYER_IDS });
            if (features.length === 0) {
                unpinProjectPanel();
            }
        });

        // Populate filters
        populateFilter(filterPhase, mFilterPhase, 'Phase');
        populateFilter(filterProgram, mFilterProgram, 'Program');
        populateFilter(filterBureau, mFilterBureau, 'Bureau_Name');
        populateFilter(filterStatus, mFilterStatus, 'Status');

        dataLoaded = true;
    }

    function populateFilter(selectEl, mobileSelectEl, prop) {
        const vals = [...new Set(allFeatures.map(f => f.properties[prop]).filter(Boolean))].sort();
        vals.forEach(v => {
            const opt = document.createElement('option');
            opt.value = v;
            opt.textContent = v;
            selectEl.appendChild(opt);
            mobileSelectEl.appendChild(opt.cloneNode(true));
        });
    }

    function phaseClass(phase) {
        if (!phase) return 'other-phase';
        if (phase === 'Construction') return 'construction';
        if (phase.startsWith('Engineering')) return 'engineering';
        if (phase === 'Planning') return 'planning';
        return 'other-phase';
    }

    function getFilteredFeatures() {
        return allFeatures.filter(f => {
            const p = f.properties;
            if (filterPhase.value && p.Phase !== filterPhase.value) return false;
            if (filterProgram.value && p.Program !== filterProgram.value) return false;
            if (filterBureau.value && p.Bureau_Name !== filterBureau.value) return false;
            if (filterStatus.value && p.Status !== filterStatus.value) return false;
            return true;
        });
    }

    function buildMapFilter() {
        const conditions = [];
        if (filterPhase.value) conditions.push(['==', ['get', 'Phase'], filterPhase.value]);
        if (filterProgram.value) conditions.push(['==', ['get', 'Program'], filterProgram.value]);
        if (filterBureau.value) conditions.push(['==', ['get', 'Bureau_Name'], filterBureau.value]);
        if (filterStatus.value) conditions.push(['==', ['get', 'Status'], filterStatus.value]);
        if (conditions.length === 0) return null;
        if (conditions.length === 1) return conditions[0];
        return ['all', ...conditions];
    }

    function featureCentroid(f) {
        const geom = f.geometry;
        if (geom.type === 'Point') return geom.coordinates;
        // Flatten to an array of [lng, lat] pairs regardless of geometry type
        let coords;
        switch (geom.type) {
            case 'MultiPoint':
            case 'LineString':
                coords = geom.coordinates; break;
            case 'MultiLineString':
            case 'Polygon':
                coords = geom.coordinates.flat(1); break;
            case 'MultiPolygon':
                coords = geom.coordinates.flat(2); break;
            default:
                coords = geom.coordinates.flat(Infinity);
                coords = Array.from({length: coords.length / 2}, (_, i) => [coords[i * 2], coords[i * 2 + 1]]);
        }
        if (!coords.length) return [0, 0];
        const sum = coords.reduce((acc, c) => [acc[0] + c[0], acc[1] + c[1]], [0, 0]);
        return [sum[0] / coords.length, sum[1] / coords.length];
    }

    function formatCost(cost) {
        if (!cost) return '';
        const n = Number(cost);
        if (isNaN(n)) return '';
        return '$' + n.toLocaleString();
    }

    function renderProjects() {
        const features = getFilteredFeatures();
        const mapFilter = buildMapFilter();
        LAYER_IDS.forEach(id => {
            try { map.setFilter(id, mapFilter); } catch (e) { /* layer may not exist yet */ }
        });

        features.sort((a, b) => (a.properties.Project_Name || '').localeCompare(b.properties.Project_Name || ''));

        if (features.length === 0) {
            projectsList.innerHTML = '<p style="padding: 20px; text-align: center; color: #888;">No projects match the current filters.</p>';
            return;
        }

        projectsList.innerHTML = features.map(f => {
            const p = f.properties;
            const pc = phaseClass(p.Phase);
            const cost = formatCost(p.Estimated_Total_Project_Cost);
            const centroid = featureCentroid(f);
            const hasDesc = p.Project_Description && p.Project_Description.trim();
            const descHtml = hasDesc
                ? `<button class="expand-btn"><span class="chevron">&#9654;</span> Details</button>
                   <div class="project-description">${p.Project_Description}</div>`
                : '';
            const urlHtml = p.URL ? `<a href="${p.URL}" target="_blank" rel="noopener" style="font-size:0.8em;color:#0074d9;" onclick="event.stopPropagation()">More info</a>` : '';
            return `
                <div class="project-card phase-${pc}" data-id="${p.Project_Number_SAP || ''}" data-lng="${centroid[0]}" data-lat="${centroid[1]}">
                    <h3>${p.Project_Name || 'Untitled'}</h3>
                    <div class="project-meta">
                        <span class="phase-badge ${pc}">${p.Phase || 'Unknown'}</span>
                        <span>${p.Program || ''}</span>
                        <span>${p.Bureau_Name || ''}</span>
                        ${cost ? `<span>${cost}</span>` : ''}
                    </div>
                    ${descHtml}
                    ${urlHtml}
                </div>
            `;
        }).join('');

        // Card click handlers
        projectsList.querySelectorAll('.project-card').forEach(card => {
            card.addEventListener('click', () => {
                const lng = parseFloat(card.dataset.lng);
                const lat = parseFloat(card.dataset.lat);

                projectsList.querySelectorAll('.project-card').forEach(c => c.classList.remove('selected'));
                card.classList.add('selected');

                if (!isNaN(lng) && !isNaN(lat)) {
                    map.flyTo({center: [lng, lat], zoom: 15});
                    popup
                        .setLngLat([lng, lat])
                        .setHTML(`<strong>${card.querySelector('h3').textContent}</strong>`)
                        .addTo(map);
                }
            });

            const expandBtn = card.querySelector('.expand-btn');
            if (expandBtn) {
                expandBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    card.classList.toggle('expanded');
                });
            }
        });
    }

    function hideNonProjectLayers() {
        savedLayerVisibility = {};
        map.getStyle().layers.forEach(layer => {
            if (LAYER_IDS.includes(layer.id)) return;
            if (layer.source === 'openmaptiles' || layer.source === 'ne2_shaded' || !layer.source) return;
            const vis = map.getLayoutProperty(layer.id, 'visibility');
            savedLayerVisibility[layer.id] = vis;
            if (vis !== 'none') {
                map.setLayoutProperty(layer.id, 'visibility', 'none');
            }
        });
    }

    function restoreLayerVisibility() {
        for (const [layerId, vis] of Object.entries(savedLayerVisibility)) {
            map.setLayoutProperty(layerId, 'visibility', vis);
        }
        savedLayerVisibility = {};
    }

    // Tab switching
    tabs.forEach(tab => {
        tab.addEventListener('click', async () => {
            if (tab.dataset.tab === 'projects') {
                projectsActive = true;
                sidebar.style.display = 'none';
                hamburger.classList.add('hide-for-reports');
                projFilterToggle.classList.add('visible');
                projectsEl.classList.remove('hidden');

                await loadData();
                hideNonProjectLayers();

                LAYER_IDS.forEach(id => {
                    map.setLayoutProperty(id, 'visibility', 'visible');
                });

                renderProjects();
                map.resize();
            } else {
                if (projectsActive) {
                    projectsActive = false;
                    projectsEl.classList.add('hidden');
                    projFilterToggle.classList.remove('visible', 'active');
                    mobileProjectsOverlay.classList.remove('open');
                    unpinProjectPanel();

                    LAYER_IDS.forEach(id => {
                        try { map.setLayoutProperty(id, 'visibility', 'none'); } catch (e) {}
                    });
                    LAYER_IDS.forEach(id => {
                        try { map.setFilter(id, null); } catch (e) {}
                    });

                    restoreLayerVisibility();
                }

                if (tab.dataset.tab === 'map') {
                    sidebar.style.display = '';
                    hamburger.classList.remove('hide-for-reports');
                }

                map.resize();
            }
        });
    });

    // Desktop filter change handlers
    [filterPhase, filterProgram, filterBureau, filterStatus].forEach(el => {
        el.addEventListener('change', () => {
            syncDesktopToMobile();
            renderProjects();
        });
    });
}

function initDemographicsViewer(map) {
    const PROXY_BASE = 'http://localhost:3001';
    const LAYER_ID = 'demographics-fill';
    const OUTLINE_LAYER_ID = 'demographics-outline';
    const SOURCE_ID = 'demographics-src';

    // Color ramp: light blue → dark blue
    const RAMP_COLORS = ['#f7fbff', '#deebf7', '#c6dbef', '#9ecae1', '#6baed6', '#3182bd', '#08519c', '#08306b'];

    const tabs = document.querySelectorAll('.tab-bar .tab');
    const demographicsEl = document.getElementById('demographics-viewer');
    const sidebar = document.querySelector('.sidebar');
    const hamburger = document.querySelector('.hamburger');
    const legendEl = document.getElementById('demo-legend');
    const statusEl = document.getElementById('demo-status');

    // Desktop controls
    const geoSelect = document.getElementById('demo-geo');
    const layerSelect = document.getElementById('demo-layer');

    // Mobile controls
    const mGeoSelect = document.getElementById('m-demo-geo');
    const mLayerSelect = document.getElementById('m-demo-layer');
    const demoFilterToggle = document.querySelector('.demographics-filter-toggle');
    const mobileDemoOverlay = document.querySelector('.mobile-demographics-overlay');

    // ACS type-ahead controls (hidden)
    const varSearchInput = document.getElementById('demo-var-search');
    const varResultsEl = document.getElementById('demo-var-results');
    const mVarSearchInput = document.getElementById('m-demo-var-search');
    const mVarResultsEl = document.getElementById('m-demo-var-results');
    let adHocVar = null;
    let searchDebounceTimer = null;

    // Layer type-ahead controls
    const layerSearchInput = document.getElementById('demo-layer-search');
    const layerResultsEl = document.getElementById('demo-layer-results');
    const mLayerSearchInput = document.getElementById('m-demo-layer-search');
    const mLayerResultsEl = document.getElementById('m-demo-layer-results');

    demoFilterToggle.addEventListener('click', () => {
        mobileDemoOverlay.classList.toggle('open');
        demoFilterToggle.classList.toggle('active');
    });

    // Hover/click panel
    const demoPanel = document.createElement('div');
    demoPanel.className = 'demographics-panel';
    document.body.appendChild(demoPanel);
    let pinnedGEOID = null;

    let demographicsActive = false;
    let savedLayerVisibility = {};
    let layerList = null;
    let currentMetadata = null;
    let currentSourceLayer = null;

    // Sync mobile → desktop
    function syncMobileToDesktop() {
        geoSelect.value = mGeoSelect.value;
        if (mLayerSelect.value) {
            layerSelect.value = mLayerSelect.value;
            clearAdHocVar();
        }
        loadLayer();
    }

    function syncDesktopToMobile() {
        mGeoSelect.value = geoSelect.value;
        mLayerSelect.value = layerSelect.value;
    }

    [mGeoSelect, mLayerSelect].forEach(el => {
        el.addEventListener('change', syncMobileToDesktop);
    });

    // --- Type-ahead search ---

    function renderVarResults(results, resultsEl) {
        if (results.length === 0) {
            resultsEl.innerHTML = '<div class="demo-var-item" style="color:#999;cursor:default;">No results</div>';
            resultsEl.classList.add('open');
            return;
        }
        resultsEl.innerHTML = results.map(v => {
            const cleanLabel = v.label.replace(/^Estimate!!/, '').replace(/!!/g, ' > ');
            return `<div class="demo-var-item" data-code="${v.code}" data-label="${cleanLabel.replace(/"/g, '&quot;')}">
                <div class="var-code">${v.code}</div>
                <div class="var-label">${cleanLabel}</div>
                ${v.concept ? `<div class="var-concept">${v.concept}</div>` : ''}
            </div>`;
        }).join('');
        resultsEl.classList.add('open');
    }

    function handleVarSearch(query, resultsEl) {
        clearTimeout(searchDebounceTimer);
        if (query.length < 2) {
            resultsEl.classList.remove('open');
            return;
        }
        searchDebounceTimer = setTimeout(async () => {
            try {
                const resp = await fetch(`${PROXY_BASE}/demographics/variables?q=${encodeURIComponent(query)}&limit=15`);
                const results = await resp.json();
                renderVarResults(results, resultsEl);
            } catch (err) {
                console.error('Variable search error:', err);
                resultsEl.classList.remove('open');
            }
        }, 300);
    }

    function selectAdHocVar(code, label) {
        adHocVar = code;
        varSearchInput.value = label;
        mVarSearchInput.value = label;
        varResultsEl.classList.remove('open');
        mVarResultsEl.classList.remove('open');
        // Deselect configured layer dropdown
        layerSelect.value = '';
        mLayerSelect.value = '';
        loadLayer();
    }

    function clearAdHocVar() {
        adHocVar = null;
        varSearchInput.value = '';
        mVarSearchInput.value = '';
        varResultsEl.classList.remove('open');
        mVarResultsEl.classList.remove('open');
    }

    // Desktop search events
    varSearchInput.addEventListener('input', () => {
        handleVarSearch(varSearchInput.value.trim(), varResultsEl);
    });
    varResultsEl.addEventListener('click', (e) => {
        const item = e.target.closest('.demo-var-item');
        if (!item || !item.dataset.code) return;
        selectAdHocVar(item.dataset.code, item.dataset.label);
    });

    // Mobile search events
    mVarSearchInput.addEventListener('input', () => {
        handleVarSearch(mVarSearchInput.value.trim(), mVarResultsEl);
    });
    mVarResultsEl.addEventListener('click', (e) => {
        const item = e.target.closest('.demo-var-item');
        if (!item || !item.dataset.code) return;
        selectAdHocVar(item.dataset.code, item.dataset.label);
    });

    // Dismiss results on click outside or Escape
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.demo-typeahead-wrap')) {
            varResultsEl.classList.remove('open');
            mVarResultsEl.classList.remove('open');
            layerResultsEl.classList.remove('open');
            mLayerResultsEl.classList.remove('open');
        }
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            varResultsEl.classList.remove('open');
            mVarResultsEl.classList.remove('open');
            layerResultsEl.classList.remove('open');
            mLayerResultsEl.classList.remove('open');
        }
    });

    // --- Layer name type-ahead ---

    function filterLayers(query) {
        if (!layerList) return [];
        const q = query.toLowerCase();
        return layerList.filter(l => l.name.toLowerCase().includes(q));
    }

    function renderLayerResults(results, resultsEl) {
        if (results.length === 0) {
            resultsEl.innerHTML = '<div class="demo-var-item" style="color:#999;cursor:default;">No matching layers</div>';
            resultsEl.classList.add('open');
            return;
        }
        resultsEl.innerHTML = results.map(l =>
            `<div class="demo-var-item" data-slug="${l.slug}">
                <div class="var-label">${l.name}</div>
            </div>`
        ).join('');
        resultsEl.classList.add('open');
    }

    function handleLayerSearch(query, resultsEl) {
        if (!query) {
            resultsEl.classList.remove('open');
            return;
        }
        renderLayerResults(filterLayers(query), resultsEl);
    }

    function selectLayerFromSearch(slug) {
        layerSelect.value = slug;
        mLayerSelect.value = slug;
        const layer = layerList.find(l => l.slug === slug);
        layerSearchInput.value = '';
        mLayerSearchInput.value = '';
        layerResultsEl.classList.remove('open');
        mLayerResultsEl.classList.remove('open');
        clearAdHocVar();
        syncDesktopToMobile();
        loadLayer();
    }

    layerSearchInput.addEventListener('input', () => {
        handleLayerSearch(layerSearchInput.value.trim(), layerResultsEl);
    });
    layerResultsEl.addEventListener('click', (e) => {
        const item = e.target.closest('.demo-var-item');
        if (!item || !item.dataset.slug) return;
        selectLayerFromSearch(item.dataset.slug);
    });

    mLayerSearchInput.addEventListener('input', () => {
        handleLayerSearch(mLayerSearchInput.value.trim(), mLayerResultsEl);
    });
    mLayerResultsEl.addEventListener('click', (e) => {
        const item = e.target.closest('.demo-var-item');
        if (!item || !item.dataset.slug) return;
        selectLayerFromSearch(item.dataset.slug);
    });

    async function fetchLayerList() {
        if (layerList) return;
        const resp = await fetch(`${PROXY_BASE}/demographics/layers`);
        layerList = await resp.json();
        layerList.forEach(l => {
            const opt = document.createElement('option');
            opt.value = l.slug;
            opt.textContent = l.name;
            layerSelect.appendChild(opt);
            mLayerSelect.appendChild(opt.cloneNode(true));
        });
    }

    function formatValue(val, type) {
        if (val === null || val === undefined) return 'N/A';
        switch (type) {
            case 'rate':     return (val * 100).toFixed(1) + '%';
            case 'currency': return '$' + Math.round(val).toLocaleString();
            case 'decimal':  return val.toFixed(1);
            default:         return Math.round(val).toLocaleString();
        }
    }

    function buildLegend(metadata) {
        if (!metadata || metadata.min === metadata.max) {
            legendEl.innerHTML = '';
            return;
        }
        const stops = 5;
        const labels = [];
        for (let i = 0; i < stops; i++) {
            const v = metadata.min + (metadata.max - metadata.min) * (i / (stops - 1));
            labels.push(formatValue(v, metadata.type));
        }

        const gradient = RAMP_COLORS.map((c, i) => {
            const pct = (i / (RAMP_COLORS.length - 1)) * 100;
            return `${c} ${pct}%`;
        }).join(', ');

        legendEl.innerHTML = `
            <div class="legend-title">${metadata.layer}</div>
            <div class="legend-ramp" style="background: linear-gradient(to right, ${gradient})"></div>
            <div class="legend-labels">
                ${labels.map(l => `<span>${l}</span>`).join('')}
            </div>
        `;
    }

    function demoPanelHTML(props, pinned) {
        const layerName = currentMetadata ? currentMetadata.layer : '';
        const type = currentMetadata ? currentMetadata.type : 'count';
        const formattedVal = formatValue(props.value, type);
        return `
            ${pinned ? '<button class="demographics-panel-close" aria-label="Close">&times;</button>' : ''}
            <h2>${props.NAME || 'Unknown'}</h2>
            <div class="demo-panel-value">${formattedVal}</div>
            <p><strong>${layerName}</strong></p>
            <p style="font-size:0.85em;color:#888;">GEOID: ${props.GEOID}</p>
        `;
    }

    function unpinDemoPanel() {
        pinnedGEOID = null;
        demoPanel.classList.remove('visible', 'pinned');
    }

    function removeDemoLayers() {
        if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
        if (map.getLayer(OUTLINE_LAYER_ID)) map.removeLayer(OUTLINE_LAYER_ID);
        if (map.getSource(SOURCE_ID)) map.removeSource(SOURCE_ID);
        currentSourceLayer = null;
    }

    function addDemoLayers(geo, layerSlug, fillColor, tilePath) {
        const sourceLayer = `${geo}_${layerSlug}`;
        const urlPath = tilePath || layerSlug;
        const tileUrl = `${PROXY_BASE}/demographics/tiles/${geo}/${urlPath}/{z}/{x}/{y}.pbf`;

        map.addSource(SOURCE_ID, {
            type: 'vector',
            tiles: [tileUrl],
            maxzoom: 16,
        });

        map.addLayer({
            id: LAYER_ID,
            type: 'fill',
            source: SOURCE_ID,
            'source-layer': sourceLayer,
            layout: { visibility: 'visible' },
            paint: {
                'fill-color': fillColor,
                'fill-opacity': 0.7
            }
        });

        map.addLayer({
            id: OUTLINE_LAYER_ID,
            type: 'line',
            source: SOURCE_ID,
            'source-layer': sourceLayer,
            layout: { visibility: 'visible' },
            paint: {
                'line-color': '#555',
                'line-width': 0.5,
                'line-opacity': 0.6
            }
        });

        currentSourceLayer = sourceLayer;
    }

    // Hover handlers — registered once, check layer existence dynamically
    map.on('mousemove', LAYER_ID, (e) => {
        if (!e.features.length) return;
        map.getCanvas().style.cursor = 'pointer';
        if (!pinnedGEOID) {
            demoPanel.innerHTML = demoPanelHTML(e.features[0].properties, false);
            demoPanel.classList.add('visible');
        }
    });
    map.on('mouseleave', LAYER_ID, () => {
        map.getCanvas().style.cursor = '';
        if (!pinnedGEOID) {
            demoPanel.classList.remove('visible');
        }
    });

    // Click → pin panel
    map.on('click', LAYER_ID, (e) => {
        if (!e.features.length) return;
        const props = e.features[0].properties;
        pinnedGEOID = props.GEOID;
        demoPanel.innerHTML = demoPanelHTML(props, true);
        demoPanel.querySelector('.demographics-panel-close').addEventListener('click', unpinDemoPanel);
        demoPanel.classList.add('visible', 'pinned');
    });

    // Click elsewhere → unpin
    map.on('click', (e) => {
        if (!pinnedGEOID) return;
        if (!map.getLayer(LAYER_ID)) return;
        const features = map.queryRenderedFeatures(e.point, { layers: [LAYER_ID] });
        if (features.length === 0) unpinDemoPanel();
    });

    async function loadLayer() {
        const geo = geoSelect.value;
        const layer = adHocVar ? `var/${adHocVar}` : layerSelect.value;
        if (!layer) return;

        statusEl.textContent = 'Loading...';
        unpinDemoPanel();

        try {
            // Fetch metadata (small JSON, not the full GeoJSON)
            const resp = await fetch(`${PROXY_BASE}/demographics/metadata/${geo}/${layer}`);
            if (!resp.ok) throw new Error(`${resp.status} ${resp.statusText}`);
            const metadata = await resp.json();
            currentMetadata = metadata;

            // Build color interpolation from min/max
            const { min, max } = metadata;
            let fillColor;
            if (min === max) {
                fillColor = RAMP_COLORS[4];
            } else {
                const stops = RAMP_COLORS.map((color, i) => {
                    const val = min + (max - min) * (i / (RAMP_COLORS.length - 1));
                    return [val, color];
                }).flat();
                fillColor = ['interpolate', ['linear'], ['coalesce', ['get', 'value'], min], ...stops];
            }

            // For ad-hoc vars, source-layer is var-{code} but URL path is var/{code}
            const tileSlug = adHocVar ? `var-${adHocVar.toLowerCase()}` : layer;
            const tilePath = adHocVar ? `var/${adHocVar}` : null;

            // Remove old source+layers, add new ones with the tile URL
            removeDemoLayers();
            addDemoLayers(geo, tileSlug, fillColor, tilePath);

            buildLegend(metadata);
            statusEl.textContent = `${metadata.layer} — ${metadata.geography}`;
        } catch (err) {
            console.error('Demographics load error:', err);
            statusEl.textContent = 'Failed to load — is the proxy running?';
        }
    }

    function hideNonDemoLayers() {
        savedLayerVisibility = {};
        map.getStyle().layers.forEach(layer => {
            if (layer.id === LAYER_ID || layer.id === OUTLINE_LAYER_ID) return;
            if (layer.source === 'openmaptiles' || layer.source === 'ne2_shaded' || !layer.source) return;
            const vis = map.getLayoutProperty(layer.id, 'visibility');
            savedLayerVisibility[layer.id] = vis;
            if (vis !== 'none') {
                map.setLayoutProperty(layer.id, 'visibility', 'none');
            }
        });
    }

    function restoreLayerVisibility() {
        for (const [layerId, vis] of Object.entries(savedLayerVisibility)) {
            map.setLayoutProperty(layerId, 'visibility', vis);
        }
        savedLayerVisibility = {};
    }

    // Tab switching
    tabs.forEach(tab => {
        tab.addEventListener('click', async () => {
            if (tab.dataset.tab === 'demographics') {
                demographicsActive = true;
                sidebar.style.display = 'none';
                hamburger.classList.add('hide-for-reports');
                demoFilterToggle.classList.add('visible');
                demographicsEl.classList.remove('hidden');

                await fetchLayerList();
                hideNonDemoLayers();

                // Auto-load first layer if not already loaded
                if (!layerSelect.value && layerList && layerList.length > 0) {
                    layerSelect.value = layerList[0].slug;
                    syncDesktopToMobile();
                }
                loadLayer();
                map.resize();
            } else {
                if (demographicsActive) {
                    demographicsActive = false;
                    demographicsEl.classList.add('hidden');
                    demoFilterToggle.classList.remove('visible', 'active');
                    mobileDemoOverlay.classList.remove('open');
                    unpinDemoPanel();
                    removeDemoLayers();
                    restoreLayerVisibility();
                }

                if (tab.dataset.tab === 'map') {
                    sidebar.style.display = '';
                    hamburger.classList.remove('hide-for-reports');
                }

                map.resize();
            }
        });
    });

    // Desktop control change handlers
    geoSelect.addEventListener('change', () => {
        syncDesktopToMobile();
        loadLayer();
    });
    layerSelect.addEventListener('change', () => {
        clearAdHocVar();
        syncDesktopToMobile();
        loadLayer();
    });
}
