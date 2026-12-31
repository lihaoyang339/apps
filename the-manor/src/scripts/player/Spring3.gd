class_name Spring3
extends RefCounted
## Damped spring on a Vector3, stepped at a fixed rate so it behaves the same at 30 and 60 FPS.
## Used for everything that is kicked and settles by itself: recoil, view punch, landing.

const STEP := 1.0 / 120.0

var x := Vector3.ZERO
var v := Vector3.ZERO
var stiffness := 150.0
var damping := 18.0
var _left := 0.0

func _init(k := 150.0, d := 18.0) -> void:
	stiffness = k
	damping = d

func kick(velocity: Vector3) -> void:
	v += velocity

func tick(delta: float) -> Vector3:
	_left = minf(_left + delta, 0.1)
	while _left >= STEP:
		v += (-x * stiffness - v * damping) * STEP
		x += v * STEP
		_left -= STEP
	return x
