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
  }}
/>
```

Only finite values greater than 0 are passed on, rounded to whole milliseconds. They apply to local playback only; cast flavours ignore them.

> NOTE: Video ads cannot start when you are using the PIP on iOS (more info available at [Google IMA SDK Docs](https://developers.google.com/interactive-media-ads/docs/sdks/ios/client-side/picture_in_picture?hl=en#starting_ads)). If you are using custom controls, you must hide your PIP button when you receive the ```STARTED``` event from ```onReceiveAdEvent``` and show it again when you receive the ```ALL_ADS_COMPLETED``` event.

### Events
To receive events from IMA SDK, you need to pass `onReceiveAdEvent` prop to `Video` component. List of events, you can find [here](https://github.com/TheWidlarzGroup/react-native-video/blob/master/src/types/Ads.ts)

Example:

```jsx
...
onReceiveAdEvent={event => console.log(event)}
...
```
