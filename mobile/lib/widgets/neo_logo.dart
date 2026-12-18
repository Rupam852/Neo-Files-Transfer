import 'package:flutter/material.dart';

/// Theme-adaptive structural vector logo (Kinetic File Wing) for Neo Files.
class NeoLogo extends StatelessWidget {
  final double size;

  const NeoLogo({super.key, this.size = 40});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final outerColor = isDark ? const Color(0xFFF8FAFC) : const Color(0xFF0F172A);
    final innerColor = isDark ? const Color(0xFF818CF8) : const Color(0xFF4F46E5);
    final cutColor = isDark ? const Color(0xFF38BDF8) : const Color(0xFF0284C7);

    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(
        painter: _NeoLogoPainter(
          outerColor: outerColor,
          innerColor: innerColor,
          cutColor: cutColor,
        ),
      ),
    );
  }
}

class _NeoLogoPainter extends CustomPainter {
  final Color outerColor;
  final Color innerColor;
  final Color cutColor;

  _NeoLogoPainter({
    required this.outerColor,
    required this.innerColor,
    required this.cutColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final sx = size.width / 64.0;
    final sy = size.height / 64.0;

    // Outer Kinetic File Wing: M8 28 L56 10 L42 54 L30 38 Z
    final outerPath = Path()
      ..moveTo(8 * sx, 28 * sy)
      ..lineTo(56 * sx, 10 * sy)
      ..lineTo(42 * sx, 54 * sy)
      ..lineTo(30 * sx, 38 * sy)
      ..close();
    canvas.drawPath(outerPath, Paint()..color = outerColor);

    // Inner Folded Accent Wing: M56 10 L30 38 L24 50 L22 33 Z
    final innerPath = Path()
      ..moveTo(56 * sx, 10 * sy)
      ..lineTo(30 * sx, 38 * sy)
      ..lineTo(24 * sx, 50 * sy)
      ..lineTo(22 * sx, 33 * sy)
      ..close();
    canvas.drawPath(innerPath, Paint()..color = innerColor);

    // Precision Cut Highlight: M30 38 L42 54 L24 50 Z
    final cutPath = Path()
      ..moveTo(30 * sx, 38 * sy)
      ..lineTo(42 * sx, 54 * sy)
      ..lineTo(24 * sx, 50 * sy)
      ..close();
    canvas.drawPath(cutPath, Paint()..color = cutColor);
  }

  @override
  bool shouldRepaint(covariant _NeoLogoPainter oldDelegate) {
    return oldDelegate.outerColor != outerColor ||
        oldDelegate.innerColor != innerColor ||
        oldDelegate.cutColor != cutColor;
  }
}
