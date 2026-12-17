/*
 *  Componentes
 *
 */

import React, { FunctionComponent } from "react";

import {
	AdOverlayProps,
	ControlsBarProps,
	HeaderMetadataProps,
	LiveButtonProps,
	MenuProps,
	NextButtonProps,
	SliderDVRProps,
	SliderVODProps,
	TimeMarkExternalButtonProps,
} from "./types";

interface CommonComponents {
	loader?: React.ReactElement;
	suspenseLoader?: React.ReactElement;
	sliderVOD?: FunctionComponent<SliderVODProps>;
	sliderDVR?: FunctionComponent<SliderDVRProps>;
	nextButton?: FunctionComponent<NextButtonProps>;
	liveButton?: FunctionComponent<LiveButtonProps>;
	/**
	 * Drawn over a local IMA ad, without taking touches, instead of IMA's "Ad 1 of 2 (0:08)" label (EITB-2119).
	 * "Learn more" and "Skip" are still IMA's.
	 * Its container has no height, to cover nothing of the ad but the label: place it from the top.
	 */
	adOverlay?: FunctionComponent<AdOverlayProps>;
	skipIntroButton?: FunctionComponent<TimeMarkExternalButtonProps>;
	skipRecapButton?: FunctionComponent<TimeMarkExternalButtonProps>;
	skipCreditsButton?: FunctionComponent<TimeMarkExternalButtonProps>;
}

export interface IPlayerCustomAudioComponents extends CommonComponents {}

export interface IPlayerCustomVideoComponents extends CommonComponents {
	mosca?: React.ReactElement;
	headerMetadata?: FunctionComponent<HeaderMetadataProps>;
	controlsBottomBar?: FunctionComponent<ControlsBarProps>;
	controlsMiddleBar?: FunctionComponent<ControlsBarProps>;
	controlsHeaderBar?: FunctionComponent<ControlsBarProps>;
	menu?: FunctionComponent<MenuProps>;
	settingsMenu?: FunctionComponent<MenuProps>;
}
