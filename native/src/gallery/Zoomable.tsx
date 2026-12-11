// One photo that the visitor can pinch to zoom, drag around and double tap.
// iOS uses the native zooming scroll view. Android has no zooming scroll view,
// so it follows two fingers with the touch responder, with no extra packages.
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, PanResponder, Platform, ScrollView, StyleSheet, View, type GestureResponderEvent, type ScrollViewInstance } from "react-native";
import { clampPan, clampScale, isZoomed, pinchScale, tapZoom, ZOOM_MAX, ZOOM_MIN, ZOOM_TAP } from "./logic";

type Props = {
  width: number;
  height: number;
  /** Told when the photo leaves or comes back to fit, so swiping can pause. */
  onZoomChange: (zoomed: boolean) => void;
  children: ReactNode;
};

const DOUBLE_TAP_MS = 280;

/** A short, still, one finger touch counts as a tap; two of those close together as a double tap. */
function useDoubleTap(onDouble: (x: number, y: number) => void) {
  const down = useRef({ t: 0, x: 0, y: 0, fingers: 0 });
  const last = useRef(0);
  return {
    onTouchStart: (e: GestureResponderEvent) => {
      const n = e.nativeEvent;
      down.current = { t: Date.now(), x: n.pageX, y: n.pageY, fingers: Math.max(down.current.fingers, n.touches.length) };
      if (n.touches.length === 1) down.current.fingers = 1;
    },
    onTouchEnd: (e: GestureResponderEvent) => {
      const n = e.nativeEvent;
      const d = down.current;
      const still = Math.hypot(n.pageX - d.x, n.pageY - d.y) < 12;
      const quick = Date.now() - d.t < 220;
      if (!still || !quick || d.fingers > 1 || n.touches.length > 0) {
        last.current = 0;
        return;
      }
      const t = Date.now();
      if (t - last.current < DOUBLE_TAP_MS) {
        last.current = 0;
        onDouble(n.locationX, n.locationY);
      } else last.current = t;
    },
  };
}

function distance(e: GestureResponderEvent): number {
  const t = e.nativeEvent.touches;
  if (t.length < 2) return 0;
  return Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY);
}

function ZoomIOS({ width, height, onZoomChange, children }: Props) {
  const ref = useRef<ScrollViewInstance>(null);
  const zoomed = useRef(false);
  const scale = useRef(ZOOM_MIN);

  const taps = useDoubleTap((locationX, locationY) => {
    const next = tapZoom(scale.current);
    const w = width / next;
    const h = height / next;
    ref.current?.scrollResponderZoomTo(
      next === ZOOM_MIN ? { x: 0, y: 0, width, height, animated: true } : { x: locationX - w / 2, y: locationY - h / 2, width: w, height: h, animated: true }
    );
  });

  return (
    <ScrollView
      ref={ref}
      style={{ width, height }}
      contentContainerStyle={{ width, height }}
      minimumZoomScale={ZOOM_MIN}
      maximumZoomScale={ZOOM_MAX}
      bouncesZoom
      centerContent
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={32}
      onScroll={(e) => {
        scale.current = e.nativeEvent.zoomScale ?? ZOOM_MIN;
        const now = isZoomed(scale.current);
        if (now !== zoomed.current) {
          zoomed.current = now;
          onZoomChange(now);
        }
      }}
    >
      <View style={{ width, height }} {...taps}>
        {children}
      </View>
    </ScrollView>
  );
}

function ZoomAndroid({ width, height, onZoomChange, children }: Props) {
  const scale = useRef(new Animated.Value(ZOOM_MIN)).current;
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;
  const now = useRef({ s: ZOOM_MIN, x: 0, y: 0 });
  const start = useRef({ s: ZOOM_MIN, x: 0, y: 0, d: 0 });
  const [, setZoomed] = useState(false);

  const apply = (s: number, x: number, y: number) => {
    const cs = clampScale(s);
    const cx = clampPan(x, cs, width);
    const cy = clampPan(y, cs, height);
    const was = isZoomed(now.current.s);
    now.current = { s: cs, x: cx, y: cy };
    scale.setValue(cs);
    tx.setValue(cx);
    ty.setValue(cy);
    if (was !== isZoomed(cs)) {
      setZoomed(isZoomed(cs));
      onZoomChange(isZoomed(cs));
    }
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        // Take the touch for two fingers, or for one finger while zoomed (to drag).
        onStartShouldSetPanResponder: (e) => e.nativeEvent.touches.length >= 2 || isZoomed(now.current.s),
        onMoveShouldSetPanResponder: (e) => e.nativeEvent.touches.length >= 2 || isZoomed(now.current.s),
        onPanResponderTerminationRequest: () => !isZoomed(now.current.s),
        onPanResponderGrant: (e) => {
          start.current = { ...now.current, d: distance(e) };
        },
        onPanResponderMove: (e, g) => {
          const d = distance(e);
          if (d > 0) {
            if (start.current.d === 0) start.current = { ...now.current, d };
            apply(pinchScale(start.current.s, start.current.d, d), start.current.x + g.dx, start.current.y + g.dy);
          } else {
            if (start.current.d !== 0) start.current = { ...now.current, d: 0, x: now.current.x - g.dx, y: now.current.y - g.dy };
            apply(now.current.s, start.current.x + g.dx, start.current.y + g.dy);
          }
        },
        onPanResponderRelease: () => {
          if (now.current.s < ZOOM_MIN + 0.05) apply(ZOOM_MIN, 0, 0);
        },
      }),
    // apply reads refs only; width and height change the limits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [width, height]
  );

  const taps = useDoubleTap((x, y) => {
    const next = tapZoom(now.current.s);
    // Zoom in toward the tapped point, or back to fit.
    if (next === ZOOM_TAP) apply(ZOOM_TAP, (width / 2 - x) * (ZOOM_TAP - 1), (height / 2 - y) * (ZOOM_TAP - 1));
    else apply(ZOOM_MIN, 0, 0);
  });

  return (
    <View style={{ width, height, overflow: "hidden" }} {...responder.panHandlers} onTouchStart={taps.onTouchStart} onTouchEnd={taps.onTouchEnd}>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: tx }, { translateY: ty }, { scale }] }]}>{children}</Animated.View>
    </View>
  );
}

export default function Zoomable(props: Props) {
  return Platform.OS === "ios" ? <ZoomIOS {...props} /> : <ZoomAndroid {...props} />;
}
