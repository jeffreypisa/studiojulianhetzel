(() => {
	'use strict';

	const main = document.querySelector('main[data-hero-image-effect]');
	const motion = matchMedia('(any-hover: hover) and (any-pointer: fine) and (prefers-reduced-motion: no-preference)');
	const modes = { warp: 1, ripple: 2, lens: 3, flowmap: 4, prism: 5 };
	if (!main || (!modes[main.dataset.heroImageEffect] && !modes[main.dataset.contentImageEffect])) return;

	const canvas = document.createElement('canvas');
	canvas.className = 'studio-image-effect-canvas';
	canvas.setAttribute('aria-hidden', 'true');

	const vertexSource = `
		attribute vec2 position;
		varying vec2 uv;

		void main() {
			uv = vec2(position.x + 1.0, 1.0 - position.y) * 0.5;
			gl_Position = vec4(position, 0.0, 1.0);
		}
	`;

	const fragmentSource = `
		precision mediump float;

		uniform sampler2D photo;
		uniform sampler2D flow;
		uniform vec2 crop;
		uniform vec2 aspect;
		uniform vec2 cursor;
		uniform vec2 drag;
		uniform float strength;
		uniform int mode;
		varying vec2 uv;

		vec4 samplePhoto(vec2 point) {
			return texture2D(photo, (clamp(point, 0.0, 1.0) - 0.5) * crop + 0.5);
		}

		void main() {
			if (mode == 4) {
				vec2 velocity = (texture2D(flow, vec2(uv.x, 1.0 - uv.y)).rg * 255.0 - 128.0) / 127.0;
				gl_FragColor = samplePhoto(uv - velocity * 0.19 * strength / aspect);
				return;
			}

			vec2 delta = (uv - cursor) * aspect;
			float distanceFromCursor = length(delta);
			float falloff = 1.0 - smoothstep(0.04, 0.48, distanceFromCursor);
			vec2 offset;

			if (mode == 5) {
				vec2 split = (delta * 0.28 + drag * 0.66) * falloff * strength / aspect;
				vec4 center = samplePhoto(uv);
				gl_FragColor = vec4(samplePhoto(uv + split).r, center.g, samplePhoto(uv - split).b, center.a);
				return;
			} else if (mode == 2) {
				float wave = sin(distanceFromCursor * 45.0 - strength * 4.0);
				offset = delta / max(distanceFromCursor, 0.015) * wave * 0.028;
			} else if (mode == 3) {
				offset = -delta * 0.49;
			} else {
				vec2 swirl = vec2(-delta.y, delta.x) * 0.26;
				offset = swirl + drag * 1.8 + delta * 0.18;
			}

			gl_FragColor = samplePhoto(uv + offset * falloff * strength / aspect);
		}
	`;

	const flowSource = `
		precision mediump float;

		uniform sampler2D previous;
		uniform vec2 aspect;
		uniform vec2 from;
		uniform vec2 to;
		uniform float decay;
		uniform float timeStep;
		varying vec2 uv;

		void main() {
			vec2 stroke = (to - from) * aspect;
			vec2 point = (uv - from) * aspect;
			float along = clamp(dot(point, stroke) / max(dot(stroke, stroke), 0.00001), 0.0, 1.0);
			float distanceFromStroke = length(point - stroke * along);
			float brush = 1.0 - smoothstep(0.04, 0.35, distanceFromStroke);
			vec2 injection = stroke * min(6.0 / timeStep, 0.85 / max(length(stroke), 0.001));

			vec2 old = (texture2D(previous, vec2(uv.x, 1.0 - uv.y)).rg * 255.0 - 128.0) / 127.0;
			// Half a quantization step prevents residual values from rounding back up.
			old = sign(old) * max(abs(old) * decay - 0.5 / 127.0, vec2(0.0));
			vec2 velocity = clamp(old + injection * brush, -1.0, 1.0);
			gl_FragColor = vec4((velocity * 127.0 + 128.0) / 255.0, 0.0, 1.0);
		}
	`;

	function createProgram(gl, fragment, uniformNames) {
		const shaders = [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragment]].map(([type, source]) => {
			const shader = gl.createShader(type);
			gl.shaderSource(shader, source);
			gl.compileShader(shader);
			return shader;
		});
		const program = gl.createProgram();
		shaders.forEach(shader => gl.attachShader(program, shader));
		gl.bindAttribLocation(program, 0, 'position');
		gl.linkProgram(program);
		shaders.forEach(shader => gl.deleteShader(shader));
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
			gl.deleteProgram(program);
			return null;
		}

		const uniforms = {};
		for (const name of uniformNames) uniforms[name] = gl.getUniformLocation(program, name);
		return { program, uniforms };
	}

	function createTexture(gl) {
		const texture = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		return texture;
	}

	function createRenderer() {
		const gl = canvas.getContext('webgl', { premultipliedAlpha: false });
		if (!gl) return null;
		const image = createProgram(gl, fragmentSource, ['photo', 'flow', 'crop', 'aspect', 'cursor', 'drag', 'strength', 'mode']);
		if (!image) return null;

		gl.disable(gl.DITHER);
		gl.useProgram(image.program);
		gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

		const photoTexture = createTexture(gl);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, photoTexture);
		gl.activeTexture(gl.TEXTURE0);
		gl.uniform1i(image.uniforms.photo, 0);
		gl.uniform1i(image.uniforms.flow, 1);
		return {
			gl,
			...image,
			maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
			maxViewport: gl.getParameter(gl.MAX_VIEWPORT_DIMS),
		};
	}

	const flowSize = 192;

	function createFlowBuffer(gl) {
		const shader = createProgram(gl, flowSource, ['previous', 'aspect', 'from', 'to', 'decay', 'timeStep']);
		if (!shader) return null;

		const targets = [];
		for (let index = 0; index < 2; index++) {
			const texture = createTexture(gl);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, flowSize, flowSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
			const framebuffer = gl.createFramebuffer();
			gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
			targets.push({ texture, framebuffer });
			if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
				for (const target of targets) {
					gl.deleteFramebuffer(target.framebuffer);
					gl.deleteTexture(target.texture);
				}
				gl.deleteProgram(shader.program);
				return null;
			}
		}
		return { ...shader, targets };
	}

	function startFlow(state, aspectX, aspectY) {
		const { gl } = renderer;
		gl.activeTexture(gl.TEXTURE1);
		const previousTexture = gl.getParameter(gl.TEXTURE_BINDING_2D);
		if (renderer.flow === undefined) renderer.flow = createFlowBuffer(gl);
		if (renderer.flow) {
			const { program, uniforms, targets } = renderer.flow;
			gl.clearColor(128 / 255, 128 / 255, 0, 1);
			for (const target of targets) {
				gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
				gl.clear(gl.COLOR_BUFFER_BIT);
			}
			gl.useProgram(program);
			gl.uniform1i(uniforms.previous, 1);
			gl.uniform2f(uniforms.aspect, aspectX, aspectY);
			state.flowIndex = 0;
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.bindTexture(gl.TEXTURE_2D, previousTexture);
		gl.activeTexture(gl.TEXTURE0);
		gl.useProgram(renderer.program);
		return !!renderer.flow;
	}

	function drawFlow(state, timeStep) {
		const { gl, flow } = renderer;
		const { uniforms, targets } = flow;
		const to = targets[1 - state.flowIndex];

		gl.useProgram(flow.program);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, targets[state.flowIndex].texture);
		gl.bindFramebuffer(gl.FRAMEBUFFER, to.framebuffer);
		gl.viewport(0, 0, flowSize, flowSize);
		gl.uniform2f(uniforms.from, state.x, state.y);
		gl.uniform2f(uniforms.to, state.nextX, state.nextY);
		gl.uniform1f(uniforms.decay, Math.exp(-timeStep * 0.028));
		gl.uniform1f(uniforms.timeStep, timeStep);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.bindTexture(gl.TEXTURE_2D, to.texture);
		gl.activeTexture(gl.TEXTURE0);
		gl.viewport(0, 0, canvas.width, canvas.height);
		gl.useProgram(renderer.program);
		state.flowIndex = 1 - state.flowIndex;
		state.x = state.nextX;
		state.y = state.nextY;
	}

	let renderer;
	let active;
	let loadedBackground;
	let frame = 0;
	const failedSources = new Set();
	const nonStaticImage = /\.(?:gif|apng|svg)(?:[?#]|$)/i;
	const fadeDuration = 1600;

	function reset() {
		cancelAnimationFrame(frame);
		frame = 0;
		if (!active) return;
		active.element.classList.remove('studio-image-effect-active');
		canvas.remove();
		active = null;
	}

	function release() {
		if (!frame) reset();
	}

	function draw(time) {
		frame = 0;
		const state = active;
		const { gl, uniforms } = renderer;
		const progress = Math.max(0, (time - state.lastMove) / fadeDuration);
		if (progress >= 1) {
			reset();
			return;
		}

		const elapsed = state.lastFrame ? time - state.lastFrame : 1000 / 60;
		const timeStep = Math.max(0.5, Math.min(3, elapsed / (1000 / 60)));
		state.lastFrame = time;
		let strength = 1 - progress * progress * (3 - 2 * progress);

		if (state.mode === modes.flowmap) {
			drawFlow(state, timeStep);
		} else {
			const cursorEase = 1 - Math.pow(0.62, timeStep);
			const dragDecay = Math.pow(0.94, timeStep);
			state.strength += (state.goal - state.strength) * (1 - Math.pow(0.78, timeStep));
			state.x += (state.nextX - state.x) * cursorEase;
			state.y += (state.nextY - state.y) * cursorEase;
			state.dragX *= dragDecay;
			state.dragY *= dragDecay;
			strength *= state.strength;
			gl.uniform2f(uniforms.cursor, state.x, state.y);
			gl.uniform2f(uniforms.drag, state.dragX, state.dragY);
		}

		gl.uniform1f(uniforms.strength, strength);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		state.element.classList.add('studio-image-effect-active');
		frame = requestAnimationFrame(draw);
	}

	function prepare(state, photo) {
		if (active !== state) return;
		const { element, background } = state;
		const bounds = element.getBoundingClientRect();
		const width = element.clientWidth;
		const height = element.clientHeight;
		if (!width || !height || !photo.naturalWidth || !photo.naturalHeight) {
			reset();
			return;
		}

		if (renderer === undefined) renderer = createRenderer();
		if (!renderer) {
			reset();
			return;
		}
		const { gl, uniforms, maxTexture, maxViewport } = renderer;
		if (renderer.photo !== photo || renderer.source !== state.source) {
			let texture = photo;
			try {
				const factor = Math.min(1, maxTexture / Math.max(photo.naturalWidth, photo.naturalHeight));
				if (factor < 1) {
					texture = document.createElement('canvas');
					texture.width = Math.max(1, Math.floor(photo.naturalWidth * factor));
					texture.height = Math.max(1, Math.floor(photo.naturalHeight * factor));
					texture.getContext('2d').drawImage(photo, 0, 0, texture.width, texture.height);
				}
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, texture);
				if (gl.getError() !== gl.NO_ERROR) throw new Error('Image texture unavailable');
				renderer.photo = photo;
				renderer.source = state.source;
			} catch {
				renderer.photo = null;
				failedSources.add(state.source);
				reset();
				return;
			}
		}

		const style = getComputedStyle(element);
		const resolution = Math.min(devicePixelRatio || 1, 1.5, 2560 / Math.max(width, height),
			maxViewport[0] / width, maxViewport[1] / height);
		canvas.width = Math.max(1, Math.round(width * resolution));
		canvas.height = Math.max(1, Math.round(height * resolution));
		Object.assign(canvas.style, {
			width: `${width}px`,
			height: `${height}px`,
			top: '0px',
			left: '0px',
			borderRadius: style.borderRadius,
			opacity: background ? '1' : style.opacity,
		});

		if (background) {
			element.append(canvas);
		} else {
			const anchor = element.closest('picture') || element;
			anchor.after(canvas);
			const origin = canvas.getBoundingClientRect();
			canvas.style.left = `${(bounds.left - origin.left) * width / (origin.width || width)}px`;
			canvas.style.top = `${(bounds.top - origin.top) * height / (origin.height || height)}px`;
		}

		const aspect = width / height;
		const aspectX = Math.max(1, aspect);
		const aspectY = Math.max(1, 1 / aspect);
		const crop = aspect / (photo.naturalWidth / photo.naturalHeight);
		const cover = background || style.objectFit === 'cover';
		if (state.mode === modes.flowmap && !startFlow(state, aspectX, aspectY)) state.mode = modes.warp;
		gl.viewport(0, 0, canvas.width, canvas.height);
		gl.uniform2f(uniforms.aspect, aspectX, aspectY);
		gl.uniform2f(uniforms.crop, cover ? Math.min(1, crop) : 1, cover ? Math.min(1, 1 / crop) : 1);
		gl.uniform1i(uniforms.mode, state.mode);
		state.lastMove = performance.now();
		frame = requestAnimationFrame(draw);
	}

	function updatePointer(event) {
		if (!motion.matches || event.pointerType !== 'mouse' || renderer === null) return;

		const target = event.target;
		const hero = target.closest('[data-image-effect-hero]');
		const image = target.closest('img');
		const functional = target.closest('a, button, label, summary, [role="link"], [role="button"], [tabindex], [data-lity], .gallery, .wp-block-gallery');
		const inline = !functional && image && !image.hasAttribute('usemap') && !image.classList.contains('emoji')
			&& image.closest('[data-image-effect-content]');
		const mode = modes[hero ? main.dataset.heroImageEffect : main.dataset.contentImageEffect];
		const element = hero
			? Array.from(hero.querySelectorAll('[data-image-effect-source]')).find(layer => layer.offsetWidth > 0)
			: inline && image;

		if (!mode || !element || (hero && hero.matches('[aria-hidden="true"]'))) {
			release();
			return;
		}

		const source = hero ? element.dataset.imageEffectSource : image.currentSrc || image.src;
		if (!source || failedSources.has(source) || nonStaticImage.test(source)) {
			reset();
			return;
		}
		const bounds = element.getBoundingClientRect();
		if (!bounds.width || !bounds.height) return;
		const x = (event.clientX - bounds.left) / bounds.width;
		const y = (event.clientY - bounds.top) / bounds.height;

		if (active?.element === element && active.source === source) {
			active.dragX = Math.max(-0.08, Math.min(0.08, (x - active.nextX) * 2));
			active.dragY = Math.max(-0.08, Math.min(0.08, (y - active.nextY) * 2));
			active.nextX = x;
			active.nextY = y;
			active.lastMove = performance.now();
			active.goal = Math.min(1, 0.72 + Math.hypot(active.dragX, active.dragY) * 3);
			return;
		}

		reset();
		const state = { element, source, mode, background: !!hero, x, y, nextX: x, nextY: y,
			dragX: 0, dragY: 0, strength: 0, goal: 0.85, lastFrame: 0 };
		active = state;
		if (!hero && image.complete && image.naturalWidth) {
			prepare(state, image);
		} else if (hero && loadedBackground?.src === source) {
			prepare(state, loadedBackground);
		} else {
			const photo = new Image();
			photo.crossOrigin = 'anonymous';
			photo.onload = () => {
				if (hero && active === state) loadedBackground = photo;
				prepare(state, photo);
			};
			photo.onerror = () => {
				failedSources.add(source);
				if (active === state) reset();
			};
			photo.src = source;
		}
	}

	main.addEventListener('pointermove', updatePointer, { passive: true });
	main.addEventListener('pointerleave', release);
	window.addEventListener('scroll', reset, { passive: true, capture: true });
	window.addEventListener('resize', reset, { passive: true });
	window.addEventListener('blur', reset);
	motion.addEventListener('change', reset);
	canvas.addEventListener('webglcontextlost', event => {
		event.preventDefault();
		reset();
		renderer = null;
	});
	canvas.addEventListener('webglcontextrestored', () => {
		renderer = undefined;
	});
})();
