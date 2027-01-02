// Self-check for the Tizen device profile: node --conditions=browser src/platform/tizen/deviceProfile.check.mjs
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

registerHooks({
	resolve(spec, ctx, next) {
		if (spec.startsWith('.') && !/\.(m?js|json)$/.test(spec)) spec += '.js'
		return next(spec, ctx)
	}
})

const env = ({ tizenVersion, model = 'LS43BM702UEXXD' }) => {
	globalThis.tizen = {
		systeminfo: {
			getCapability: (key) => (key === 'http://tizen.org/feature/platform.version' ? String(tizenVersion) : null)
		}
	}
	globalThis.webapis = {
		productinfo: {
			getRealModel: () => model,
			getModel: () => model,
			getFirmware: () => '',
			getDuid: () => 'duid',
			is8KPanelSupported: () => false,
			isUdPanelSupported: () => true
		},
		avinfo: {
			isHdrTvSupport: () => true,
			isDolbyVisionSupport: () => false
		},
		systeminfo: {
			isSupportedAudioCodec: () => true
		}
	}
}

const { clearCapabilitiesCache, getDeviceCapabilities, getJellyfinDeviceProfile } = await import('./deviceProfile.js')
const transcodedCodecs = (profile) => profile.TranscodingProfiles.map((entry) => entry.VideoCodec)

// AV1 direct plays from MKV/MP4 on every Tizen version that supports it, but no AV1 transcoding
// profile is offered. Jellyfin can't keep an AV1-only profile to copying, so any needed transcode
// would ask for an AV1 encoder (failing on servers without one) or send AV1 in fMP4 HLS; the TS
// hevc,h264 profile has the server encode the video instead.
for (const tizenVersion of [6, 6.5, 8]) {
	env({ tizenVersion, model: tizenVersion === 6.5 ? 'QN55S95BAFXZA' : 'LS43BM702UEXXD' })
	clearCapabilitiesCache()
	assert.equal((await getDeviceCapabilities()).av1, true)
	const profile = await getJellyfinDeviceProfile()
	assert.ok(profile.DirectPlayProfiles.some((entry) => entry.VideoCodec?.split(',').includes('av1')))
	assert.equal(transcodedCodecs(profile).some((codec) => /\bav1\b/.test(codec)), false)
	assert.ok(!profile.TranscodingProfiles.some((entry) => entry.Container === 'mp4'))
	assert.ok(transcodedCodecs(profile).includes('hevc,h264'))
	if (tizenVersion !== 6.5) continue
	// AV1 levels are ffprobe's raw seq_level_idx (5.3 = 15, 7.3 = 23, reserved 31), not a decoder
	// limit: a 4K level 31 file direct plays, so only the bit-depth condition stays.
	const av1Profile = profile.CodecProfiles.find((entry) => entry.Codec === 'av1')
	assert.ok(av1Profile)
	assert.equal(av1Profile.Conditions.some((condition) => condition.Property === 'VideoLevel'), false)
	assert.deepEqual(
		av1Profile.Conditions.filter((condition) => condition.Property === 'VideoBitDepth').map((condition) => condition.Value),
		['10']
	)
}
