# A2UI Playground catalog

The custom component definitions and renderers come from the MIT-licensed CopilotKit A2UI Playground. The standard components come from `@copilotkit/react-core` 1.85.0. The source revision is [3e521eaa](https://github.com/CopilotKit/CopilotKit/tree/3e521eaa3f75f27e17ab09dc91b4da0f1a960293/examples/showcases/a2ui-playground).

Brigadier bundles the catalog locally with its session-thread theme. The map renderers use local geography and the video renderers open external media through Brigadier's link handling.

The offline basemap uses the public-domain [Natural Earth 1:110m Land dataset](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_110m_land.geojson) converted to an SVG path. The offline basemap includes coastline geometry at world scale. Street imagery and maps with live tile loading are outside the embedded page.
