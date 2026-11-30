'use strict';

const INITIAL_TRANSFORM = Object.freeze({ scale: 1, rotationX: 0, rotationY: 0 });

AFRAME.registerComponent('grace-visibility', {
  schema: { delay: { type: 'number', default: 1200 } },

  init() {
    this.markerFound = false;
    this.visibleUntil = 0;

    this.el.addEventListener('markerFound', () => {
      this.markerFound = true;
      this.visibleUntil = 0;
      this.el.object3D.visible = true;
      updateGuide('マップを動かして見てみよう');
    });

    this.el.addEventListener('markerLost', () => {
      this.markerFound = false;
      this.visibleUntil = performance.now() + this.data.delay;
      updateGuide('LUマーカーをもう一度映してください');
    });
  },

  tick() {
    if (this.markerFound) {
      this.el.object3D.visible = true;
      return;
    }

    if (this.visibleUntil > 0 && performance.now() < this.visibleUntil) {
      this.el.object3D.visible = true;
    } else if (this.visibleUntil > 0) {
      this.el.object3D.visible = false;
    }
  }
});

AFRAME.registerComponent('touch-transform', {
  schema: {
    minScale: { type: 'number', default: 0.55 },
    maxScale: { type: 'number', default: 2.8 },
    rotationSensitivity: { type: 'number', default: 0.45 }
  },

  init() {
    this.scale = INITIAL_TRANSFORM.scale;
    this.rotationX = INITIAL_TRANSFORM.rotationX;
    this.rotationY = INITIAL_TRANSFORM.rotationY;
    this.lastTouch = null;
    this.lastPinchDistance = null;
    this.transformFrame = null;

    this.onTouchStart = this.onTouchStart.bind(this);
    this.onTouchMove = this.onTouchMove.bind(this);
    this.onTouchEnd = this.onTouchEnd.bind(this);
    this.reset = this.reset.bind(this);

    document.addEventListener('touchstart', this.onTouchStart, { passive: false });
    document.addEventListener('touchmove', this.onTouchMove, { passive: false });
    document.addEventListener('touchend', this.onTouchEnd, { passive: false });
    document.addEventListener('touchcancel', this.onTouchEnd, { passive: false });
    document.getElementById('resetButton').addEventListener('click', this.reset);
  },

  remove() {
    document.removeEventListener('touchstart', this.onTouchStart);
    document.removeEventListener('touchmove', this.onTouchMove);
    document.removeEventListener('touchend', this.onTouchEnd);
    document.removeEventListener('touchcancel', this.onTouchEnd);
    document.getElementById('resetButton')?.removeEventListener('click', this.reset);
    if (this.transformFrame) cancelAnimationFrame(this.transformFrame);
  },

  isControl(target) {
    return Boolean(target.closest?.('.controls'));
  },

  distance(touchA, touchB) {
    return Math.hypot(touchB.clientX - touchA.clientX, touchB.clientY - touchA.clientY);
  },

  onTouchStart(event) {
    if (this.isControl(event.target)) return;

    if (event.touches.length === 1) {
      this.lastTouch = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      this.lastPinchDistance = null;
    } else if (event.touches.length === 2) {
      this.lastPinchDistance = this.distance(event.touches[0], event.touches[1]);
      this.lastTouch = null;
    }
  },

  onTouchMove(event) {
    if (this.isControl(event.target)) return;
    event.preventDefault();

    if (event.touches.length === 1 && this.lastTouch) {
      const touch = event.touches[0];
      const deltaX = touch.clientX - this.lastTouch.x;
      const deltaY = touch.clientY - this.lastTouch.y;
      this.rotationY += deltaX * this.data.rotationSensitivity;
      this.rotationX = THREE.MathUtils.clamp(
        this.rotationX - deltaY * this.data.rotationSensitivity,
        -60,
        60
      );
      this.lastTouch = { x: touch.clientX, y: touch.clientY };
      this.applyTransform();
    } else if (event.touches.length === 2) {
      const distance = this.distance(event.touches[0], event.touches[1]);
      if (this.lastPinchDistance) {
        this.scale = THREE.MathUtils.clamp(
          this.scale * (distance / this.lastPinchDistance),
          this.data.minScale,
          this.data.maxScale
        );
        this.applyTransform();
      }
      this.lastPinchDistance = distance;
    }
  },

  onTouchEnd(event) {
    if (event.touches.length === 0) {
      this.lastTouch = null;
      this.lastPinchDistance = null;
    } else if (event.touches.length === 1) {
      this.lastTouch = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      this.lastPinchDistance = null;
    }
  },

  applyTransform() {
    if (this.transformFrame) return;

    this.transformFrame = requestAnimationFrame(() => {
      this.el.object3D.scale.setScalar(this.scale);
      this.el.object3D.rotation.set(
        THREE.MathUtils.degToRad(this.rotationX),
        THREE.MathUtils.degToRad(this.rotationY),
        0
      );
      this.transformFrame = null;
    });
  },

  reset() {
    this.scale = INITIAL_TRANSFORM.scale;
    this.rotationX = INITIAL_TRANSFORM.rotationX;
    this.rotationY = INITIAL_TRANSFORM.rotationY;
    this.lastTouch = null;
    this.lastPinchDistance = null;
    this.applyTransform();
    updateGuide('表示を初期状態に戻しました');
  }
});

AFRAME.registerComponent('look-at-camera', {
  init() {
    this.cameraPosition = new THREE.Vector3();
  },

  tick(time) {
    // ラベルの追従性を保ちつつ、毎フレーム計算より負荷を抑える（約30fps）
    if (this.lastUpdate && time - this.lastUpdate < 33) return;
    this.lastUpdate = time;

    const camera = document.getElementById('arCamera')?.object3D;
    if (!camera) return;
    camera.getWorldPosition(this.cameraPosition);
    this.el.object3D.lookAt(this.cameraPosition);
  }
});

// 古いスマートフォンでミップマップ生成が崩れ、市松模様になるのを防ぎます。
AFRAME.registerComponent('stable-map-texture', {
  init() {
    this.configureTexture = this.configureTexture.bind(this);
    this.el.addEventListener('materialtextureloaded', this.configureTexture);
    this.el.addEventListener('object3dset', this.configureTexture);
    this.configureTexture();
  },

  remove() {
    this.el.removeEventListener('materialtextureloaded', this.configureTexture);
    this.el.removeEventListener('object3dset', this.configureTexture);
  },

  configureTexture() {
    const texture = this.el.getObject3D('mesh')?.material?.map;
    if (!texture) return;

    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 1;
    texture.needsUpdate = true;
  }
});

function updateGuide(message) {
  const guide = document.getElementById('guide');
  if (guide) guide.textContent = message;
}
