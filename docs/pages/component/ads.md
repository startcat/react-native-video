# Ads

## IMA SDK
`react-native-video` has built-in support for Google IMA SDK for Android and iOS. To enable it please refer to [installation section](/installation)

### Usage
To use AVOD, you need to pass `adTagUrl` prop to `Video` component. `adTagUrl` is a VAST uri. 

Example:
```
adTagUrl="https://pubads.g.doubleclick.net/gampad/ads?iu=/21775744923/external/vmap_ad_samples&sz=640x480&cust_params=sample_ar%3Dpremidpostoptimizedpodbumper&ciu_szs=300x250&gdfp_req=1&ad_rule=1&output=vmap&unviewed_position_start=1&env=vp&impl=s&cmsid=496&vid=short_onecue&correlator="
```

### Inline VAST or VMAP

`adTagUrl` can also carry the ad response itself as a `data:` URI ([RFC 2397](https://www.rfc-editor.org/rfc/rfc2397)), in UTF-8. This is useful when the app gets several ad breaks, each with its own VAST tag, and combines them into one VMAP:

```js
const vmap = `<?xml version="1.0" encoding="UTF-8"?>
<vmap:VMAP xmlns:vmap="http://www.iab.net/videosuite/vmap" version="1.0">
  <vmap:AdBreak timeOffset="start" breakType="linear" breakId="pre">
    <vmap:AdSource><vmap:AdTagURI templateType="vast3"><![CDATA[${preRollTag}]]></vmap:AdTagURI></vmap:AdSource>
  </vmap:AdBreak>
  <vmap:AdBreak timeOffset="00:10:00.000" breakType="linear" breakId="mid-1">
    <vmap:AdSource><vmap:AdTagURI templateType="vast3"><![CDATA[${midRollTag}]]></vmap:AdTagURI></vmap:AdSource>
  </vmap:AdBreak>
</vmap:VMAP>`;

// percent-encoded
adTagUrl={`data:application/xml,${encodeURIComponent(vmap)}`}
// or base64 of the UTF-8 bytes
adTagUrl={`data:application/xml;base64,${base64}`}
```

- iOS: the response is decoded and passed to IMA as `adsResponse`. If it cannot be decoded, the content plays without ads, as with an ad loading error.
- Android: media3 reads the `data:` URI and passes it to IMA as the ads response. Percent-encoded URIs are converted to base64 first, because media3 decodes them twice and splits them at every comma.
- IMA still requests the ad tags inside the VMAP, so `adVastLoadTimeoutMs` applies to them.
- If the URI cannot be decoded (for example, an invalid `%` escape), the content plays without ads on both platforms.
- Cast: the `Player` cast flavours do not send a `data:` URI to the receiver, because it would go whole in the LOAD message, which is capped at 64 KB. On Cast the content plays without ads.

### Timeouts

Two optional props set IMA's timeouts, in milliseconds. Without them, or with `0`, IMA keeps its defaults:

| Prop | What it limits | Android | iOS |
| --- | --- | --- | --- |
| `adVastLoadTimeoutMs` | Loading a VAST response: the ad tag request and every wrapper | `setVastLoadTimeoutMs` | `IMAAdsRequest.vastLoadTimeout` |
| `adMediaLoadTimeoutMs` | Loading an ad media file; when it runs out, IMA skips to the next ad in the pod | `setMediaLoadTimeoutMs` | `IMAAdsRenderingSettings.loadVideoTimeout` (default 8 s) |

On Android they are read when the ads loader is created, which happens together with the player, so a change only applies once the player is recreated (as with `adLanguage`). On iOS they are read for each ad request and ads manager, so a change applies to the next source.

### AirPlay (iOS)

IMA plays ads in its own player. When an ad ends with the content on an Apple TV, the Apple TV closes the connection and the content goes back to the device. With `skipAdsOnExternalPlayback`, every ad break is discarded while the output route is AirPlay and the content stays on the TV. It is checked for each break, a discarded break emits no ad events, and an AirPlay speaker also counts. It is off by default and does nothing on Android. An ad that is already playing when the Apple TV connects ends on the device, and then the content goes on on the TV.

### Which ad breaks play (VMAP)

By default IMA plays the breaks of a VMAP on its own: the last one before the position, and the earlier ones are lost. With `controlAdBreaks`, JS decides. A plain VAST is not affected.

`onReceiveAdEvent` brings two events of our own:

- `AD_CUE_POINTS`, once per ad request: `cuePoints` in content seconds (`0` pre-roll, `-1` post-roll). An array on iOS and a comma-separated string on Android.
- `AD_BREAK_DROPPED`: IMA offered the break at `timeOffset` (s), it was not played and it will not be offered again.

Each platform asks at a different moment:

| | iOS | Android |
| --- | --- | --- |
| When JS decides | IMA offers a break with `AD_BREAK_READY` (`timeOffset`, `contentTime`) and waits for `videoRef.resolveAdBreak(play)` | In the seek: `videoRef.seek(time, tolerance, adBreak)`, with the cue point that plays, or `-1` for none |
| A break reached by playing | Also offered | Plays, unless `skipMidrolls` is set |
| A seek during a break | The content moves under the ad | Waits for the break to end, and plays no other one |

Rules that hold on both: no mid-roll at or before the start position, the pre-roll plays when resuming, and a break that has played does not play again. After the post-roll IMA plays no more breaks.

`hideAdLabel` removes IMA's "Ad 1 of 2 (0:08)" label so the app can draw its own. "Learn more" and "Skip" are always IMA's.

On Android these three props are read when the ads loader is created, except `skipMidrolls`, which can change at any time. The adapter to media3 is `MidrollImaFactory`, in media3's own package because `ImaAdsLoader.Builder.setImaFactory` is package-private: check it when media3 is updated.

### With the `Player` component

The `Player` component takes the same options in `playerAds`:

```jsx
<Player
  playerAds={{
    adTagUrl, // URL or data: URI
    language: 'es',
    vastLoadTimeoutMs: 5000, // → adVastLoadTimeoutMs
    mediaLoadTimeoutMs: 5000, // → adMediaLoadTimeoutMs
    skipOnExternalPlayback: true, // → skipAdsOnExternalPlayback (iOS)
    midrolls: { allowed: true }, // → controlAdBreaks, with the rules below
  }}
  components={{ adOverlay: MyAdLabel }} // → hideAdLabel
/>
```

Only finite timeouts greater than 0 are passed on, rounded to whole milliseconds. All of them apply to local playback only; cast flavours ignore them.

With `midrolls`, the `Player` applies these rules (the ones of the EITB web player):

- After a forward seek, only the last break crossed plays. The others stay pending.
- After a backward seek no break plays, except the last pending one before the new position when there is none to reach in the next 60 seconds.
- Two seeks in a row play one break at most.
- `allowed: false` (live, short contents) drops every mid-roll but keeps the pre-roll and the post-roll.

The pending breaks are in `midrollMarks` (s), in the props of `components.sliderVOD`. `components.adOverlay` is drawn over every local ad, pre-roll and post-roll included, with `position`, `total` and `remainingSeconds`; any of them can be missing. It takes no touches, and its container has no height: place it from the top (`position: "absolute"` with `top`), so that nothing but the label covers the ad. IMA counts any view over the ad, even a transparent one, as an obstruction when it measures viewability. `events.onEnd` waits for the post-roll. Without `midrolls`, IMA plays the breaks on its own, as before.

> NOTE: Video ads cannot start when you are using the PIP on iOS (more info available at [Google IMA SDK Docs](https://developers.google.com/interactive-media-ads/docs/sdks/ios/client-side/picture_in_picture?hl=en#starting_ads)). If you are using custom controls, you must hide your PIP button when you receive the ```STARTED``` event from ```onReceiveAdEvent``` and show it again when you receive the ```ALL_ADS_COMPLETED``` event.

### Events
To receive events from IMA SDK, you need to pass `onReceiveAdEvent` prop to `Video` component. List of events, you can find [here](https://github.com/TheWidlarzGroup/react-native-video/blob/master/src/types/Ads.ts)

Example:

```jsx
...
onReceiveAdEvent={event => console.log(event)}
...
```
