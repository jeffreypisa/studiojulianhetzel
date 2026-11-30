<?php

function studio_image_effect_choices() {
	return array(
		'off'     => 'Uit',
		'flowmap' => 'Flowmap — vloeibaar spoor',
		'warp'    => 'Warp — draaiing',
		'ripple'  => 'Ripple — waterkringen',
		'lens'    => 'Lens — vergroting',
		'prism'   => 'Prisma — kleursplitsing',
	);
}

add_action( 'acf/init', function () {
	if ( ! function_exists( 'acf_add_options_sub_page' ) ) {
		return;
	}

	acf_add_options_sub_page( array(
		'page_title'  => 'Afbeeldingseffecten',
		'menu_title'  => 'Afbeeldingseffecten',
		'menu_slug'   => 'studio-image-effects',
		'parent_slug' => 'acf-options-thema-opties',
	) );

	acf_add_local_field_group( array(
		'key'      => 'group_studio_image_effects',
		'title'    => 'Effect bij muisbeweging',
		'fields'   => array(
			array(
				'key'           => 'field_studio_hero_image_effect',
				'name'          => 'studio_hero_image_effect',
				'label'         => 'Fotohero’s',
				'instructions'  => 'Het effect op fotobanners op de homepage en projectpagina’s.',
				'type'          => 'select',
				'choices'       => studio_image_effect_choices(),
				'default_value' => 'flowmap',
			),
			array(
				'key'           => 'field_studio_content_image_effect',
				'name'          => 'studio_content_image_effect',
				'label'         => 'Losse afbeeldingen',
				'instructions'  => 'Het effect op ongekoppelde afbeeldingen in de inhoud.',
				'type'          => 'select',
				'choices'       => studio_image_effect_choices(),
				'default_value' => 'warp',
			),
		),
		'location' => array( array( array(
			'param'    => 'options_page',
			'operator' => '==',
			'value'    => 'studio-image-effects',
		) ) ),
	) );
} );

function studio_get_image_effects() {
	$effects = array(
		'hero'    => 'studio_hero_image_effect',
		'content' => 'studio_content_image_effect',
	);
	$choices = studio_image_effect_choices();
	$defaults = array( 'hero' => 'flowmap', 'content' => 'warp' );

	foreach ( $effects as $location => $field ) {
		$value = function_exists( 'get_field' ) ? get_field( $field, 'option' ) : false;
		$effects[ $location ] = is_string( $value ) && isset( $choices[ $value ] ) ? $value : $defaults[ $location ];
	}

	return $effects;
}

add_filter( 'timber_context', function ( $context ) {
	$context['image_effects'] = studio_get_image_effects();
	return $context;
} );

add_action( 'wp_enqueue_scripts', function () {
	$effects = studio_get_image_effects();
	if ( ! is_singular() || ( 'off' === $effects['content'] && 'off' === $effects['hero'] ) ) {
		return;
	}

	$directory = get_template_directory();
	$uri = get_template_directory_uri();
	$style = '/assets/css/image-effects.css';
	$script = '/assets/js/image-effects.js';
	wp_enqueue_style( 'studio-image-effects', $uri . $style, array(), filemtime( $directory . $style ) );
	wp_enqueue_script( 'studio-image-effects', $uri . $script, array(), filemtime( $directory . $script ), true );
} );
