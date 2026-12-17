import { StyleSheet } from "react-native";

export const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: "black",
	},
	audioContainer: {
		flex: 1,
		backgroundColor: "transparent",
	},
	playerWrapper: {
		flex: 1,
		justifyContent: "center",
		alignContent: "center",
		alignItems: "center",
		backgroundColor: "black",
	},
	player: {
		alignSelf: "center",
		aspectRatio: 16 / 9,
		backgroundColor: "black",
	},
	audioPlayer: {
		position: "absolute",
		bottom: -1000,
	},
	playerFullHeight: {
		height: "100%",
	},
	playerFullWidth: {
		width: "100%",
	},
	// EITB-2119: sin alto, para no tapar el anuncio más que con el rótulo. IMA cuenta como obstrucción cualquier
	// vista que haya encima, también una transparente.
	adOverlay: {
		position: "absolute",
		top: 0,
		left: 0,
		right: 0,
		height: 0,
	},
});
