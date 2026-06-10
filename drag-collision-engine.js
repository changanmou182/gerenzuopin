class DragCollisionEngine {
  constructor(options = {}) {
    this.layer =
      typeof options.layer === "string"
        ? document.querySelector(options.layer)
        : options.layer || document;
    this.selector = options.selector || ".shape";
    this.bounds = options.bounds || window;
    this.boundsPad = options.boundsPad ?? 18;
    this.boundsInsetBottom = options.boundsInsetBottom ?? 0;
    this.gravity = options.gravity ?? 32;
    this.dragFollow = options.dragFollow ?? 0.42;
    this.restitution = options.restitution ?? 0.72;
    this.friction = options.friction ?? 0.992;
    this.activeFriction = options.activeFriction ?? 0.74;
    this.centerPull = options.centerPull ?? 0.015;
    this.settleAtStart = options.settleAtStart ?? false;
    this.rotateAfterDrag = options.rotateAfterDrag ?? false;
    this.onDragStart = options.onDragStart || (() => {});
    this.onDragEnd = options.onDragEnd || (() => {});
    this.onUpdate = options.onUpdate || this.defaultRenderer;

    this.pointer = { id: null, x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0 };
    this.bodies = [];
    this.active = null;
    this.hasDragged = false;
    this.lastTime = performance.now();
    this.raf = 0;

    this.handlePointerMove = this.handlePointerMove.bind(this);
    this.handlePointerUp = this.handlePointerUp.bind(this);
    this.tick = this.tick.bind(this);
    this.resize = this.resize.bind(this);
  }

  init() {
    const nodes = [...this.layer.querySelectorAll(this.selector)];
    this.bodies = nodes.map((el, index) => this.createBody(el, index));

    this.bodies.forEach((body) => {
      body.onPointerDown = (event) => {
        event.preventDefault();
        this.selectBody(event, body);
      };
      body.el.addEventListener("pointerdown", body.onPointerDown);
    });

    window.addEventListener("pointermove", this.handlePointerMove);
    window.addEventListener("pointerup", this.handlePointerUp);
    window.addEventListener("pointercancel", this.handlePointerUp);
    window.addEventListener("resize", this.resize);

    this.resize();
    this.bodies.forEach((body) => this.onUpdate(body, this));
    this.raf = requestAnimationFrame(this.tick);
    return this;
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.bodies.forEach((body) => {
      body.el.removeEventListener("pointerdown", body.onPointerDown);
    });
    window.removeEventListener("pointermove", this.handlePointerMove);
    window.removeEventListener("pointerup", this.handlePointerUp);
    window.removeEventListener("pointercancel", this.handlePointerUp);
    window.removeEventListener("resize", this.resize);
  }

  createBody(el, index) {
    const styles = getComputedStyle(el);
    const size = parseFloat(styles.getPropertyValue("--size")) || el.offsetWidth || 160;
    const x = Number(el.dataset.x) || 120 + index * 140;
    const y = Number(el.dataset.y) || 120 + index * 60;

    const initialVx = Number(el.dataset.vx) || 0;
    const initialVy = Number(el.dataset.vy) || 0;
    const initialVa = Number(el.dataset.spin) || 0;

    return {
      el,
      index,
      size,
      radius: Number(el.dataset.radius) || size / 2,
      x,
      y,
      ox: x,
      oy: y,
      vx: this.settleAtStart ? 0 : initialVx,
      vy: this.settleAtStart ? 0 : initialVy,
      angle: Number(el.dataset.angle) || index * 0.35,
      va: this.settleAtStart ? 0 : initialVa,
      mass: Number(el.dataset.mass) || Math.max(1, size / 95),
    };
  }

  defaultRenderer(body) {
    body.el.style.transform = `translate3d(${body.x - body.size / 2}px, ${
      body.y - body.size / 2
    }px, 0) rotate(${body.angle}rad)`;
  }

  getBoundsSize() {
    if (this.bounds === window) {
      return { width: window.innerWidth, height: window.innerHeight };
    }

    const rect = this.bounds.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  }

  getPoint(event) {
    if (this.bounds === window) {
      return { x: event.clientX, y: event.clientY };
    }

    const rect = this.bounds.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  selectBody(event, body) {
    this.active = body;
    this.hasDragged = true;
    this.pointer.id = event.pointerId;
    const p = this.getPoint(event);
    this.pointer.x = p.x;
    this.pointer.y = p.y;
    this.pointer.px = p.x;
    this.pointer.py = p.y;
    this.pointer.vx = 0;
    this.pointer.vy = 0;
    body.el.classList.add("is-active");
    body.el.setPointerCapture?.(event.pointerId);
    this.onDragStart(body, this);
  }

  handlePointerMove(event) {
    if (!this.active || this.pointer.id !== event.pointerId) return;
    const p = this.getPoint(event);
    this.pointer.vx = p.x - this.pointer.x;
    this.pointer.vy = p.y - this.pointer.y;
    this.pointer.px = this.pointer.x;
    this.pointer.py = this.pointer.y;
    this.pointer.x = p.x;
    this.pointer.y = p.y;
  }

  handlePointerUp(event) {
    if (!this.active || this.pointer.id !== event.pointerId) return;

    this.active.vx += this.pointer.vx * 0.92;
    this.active.vy += this.pointer.vy * 0.92;
    if (!this.rotateAfterDrag || this.hasDragged) {
      this.active.va += this.clamp(this.pointer.vx * 0.0022, -1.2, 1.2);
    }
    this.active.el.classList.remove("is-active");
    this.onDragEnd(this.active, this);
    this.active = null;
    this.pointer.id = null;
  }

  clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  resolveCircleCollision(a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const distance = Math.hypot(dx, dy) || 0.001;
    const minDistance = a.radius + b.radius;
    if (distance >= minDistance) return;

    const nx = dx / distance;
    const ny = dy / distance;
    const overlap = minDistance - distance;
    const totalMass = a.mass + b.mass;
    const aShare = b.mass / totalMass;
    const bShare = a.mass / totalMass;

    if (a !== this.active) {
      a.x -= nx * overlap * aShare;
      a.y -= ny * overlap * aShare;
    }

    if (b !== this.active) {
      b.x += nx * overlap * bShare;
      b.y += ny * overlap * bShare;
    }

    const rvx = b.vx - a.vx;
    const rvy = b.vy - a.vy;
    const velocityAlongNormal = rvx * nx + rvy * ny;
    if (velocityAlongNormal > 0) return;

    const impulse =
      (-(1 + this.restitution) * velocityAlongNormal) / (1 / a.mass + 1 / b.mass);
    const ix = impulse * nx;
    const iy = impulse * ny;

    const canRotate = !this.rotateAfterDrag || this.hasDragged;

    if (a !== this.active) {
      a.vx -= ix / a.mass;
      a.vy -= iy / a.mass;
      if (canRotate) {
        a.va -= this.clamp((iy - ix) * 0.00085, -0.1, 0.1);
      }
    }

    if (b !== this.active) {
      b.vx += ix / b.mass;
      b.vy += iy / b.mass;
      if (canRotate) {
        b.va += this.clamp((ix - iy) * 0.00085, -0.1, 0.1);
      }
    }
  }

  resolveBounds(body, width, height) {
    const r = body.radius;
    const pad = this.boundsPad;
    const bottomLimit = height - r - pad - this.boundsInsetBottom;

    const canRotate = !this.rotateAfterDrag || this.hasDragged;

    if (body.x < r + pad) {
      body.x = r + pad;
      body.vx = Math.abs(body.vx) * 0.78;
      if (canRotate) body.va += 0.04;
    } else if (body.x > width - r - pad) {
      body.x = width - r - pad;
      body.vx = -Math.abs(body.vx) * 0.78;
      if (canRotate) body.va -= 0.04;
    }

    if (body.y < r + pad) {
      body.y = r + pad;
      body.vy = Math.abs(body.vy) * 0.78;
      if (canRotate) body.va -= 0.032;
    } else if (body.y > bottomLimit) {
      body.y = bottomLimit;
      body.vy = -Math.abs(body.vy) * 0.78;
      body.vx *= 0.97;
      body.va *= 0.985;
    }
  }

  resize() {
    const { width, height } = this.getBoundsSize();
    const scaleX = width / 1280;
    const scaleY = height / 720;
    const maxY = height - this.boundsInsetBottom;

    this.bodies.forEach((body) => {
      body.x = this.clamp(body.ox * scaleX, body.radius + 24, width - body.radius - 24);
      body.y = this.clamp(body.oy * scaleY, body.radius + 24, maxY - body.radius - 24);
    });
  }

  tick(now) {
    const dt = Math.min(0.032, (now - this.lastTime) / 1000 || 0.016);
    this.lastTime = now;
    const { width, height } = this.getBoundsSize();

    const canRotate = !this.rotateAfterDrag || this.hasDragged;

    if (this.active) {
      const dx = this.pointer.x - this.active.x;
      const dy = this.pointer.y - this.active.y;
      this.active.vx += dx * this.dragFollow;
      this.active.vy += dy * this.dragFollow;
      if (canRotate) {
        this.active.va += this.clamp(
          (this.pointer.vx * dy - this.pointer.vy * dx) * 0.000004,
          -0.07,
          0.07,
        );
      }
    }

    this.bodies.forEach((body) => {
      const pull = body === this.active ? 0 : this.centerPull;
      body.vx += (width * 0.5 - body.x) * pull * dt;
      body.vy += (height * 0.52 - body.y) * pull * dt;
      body.vy += this.gravity * dt;
      body.x += body.vx * dt;
      body.y += body.vy * dt;
      if (canRotate) {
        body.angle += body.va * dt * 6;
      } else {
        body.va = 0;
      }
      body.vx *= body === this.active ? this.activeFriction : this.friction;
      body.vy *= body === this.active ? this.activeFriction : this.friction;
      if (canRotate) body.va *= 0.982;
      this.resolveBounds(body, width, height);
    });

    for (let pass = 0; pass < 3; pass += 1) {
      for (let i = 0; i < this.bodies.length; i += 1) {
        for (let j = i + 1; j < this.bodies.length; j += 1) {
          this.resolveCircleCollision(this.bodies[i], this.bodies[j]);
        }
      }
    }

    this.bodies.forEach((body) => this.onUpdate(body, this));
    this.raf = requestAnimationFrame(this.tick);
  }
}

window.DragCollisionEngine = DragCollisionEngine;
