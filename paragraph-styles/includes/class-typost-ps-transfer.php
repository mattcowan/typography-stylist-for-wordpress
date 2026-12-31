<?php
/**
 * Paragraph styles in export files (#205)
 *
 * Registers the `paragraphStyles` section on core's `typost_export_sections`
 * filter. Each style is written as
 *
 *     { "key": "s2", "name": "Body – First", "basedOn": "s1",
 *       "properties": { "fontId": "f1", "initialHang": 0, ... } }
 *
 * `key` and `basedOn` are file-local (s1, s2, ...) and `fontId` is a font
 * key from the file's font map, so nothing in the file names an ID of the
 * source site. A style with a parent is written with its own properties
 * only, exactly as stored, so inheritance survives the trip.
 *
 * GREP styles (#196) are written as `"grepRules": [{"pattern": "acronyms",
 * "style": "s3"}, {"pattern": "custom", "regex": "…", "style": "s4"}]`:
 * the style a rule applies is a file key too (and is exported with it),
 * and a built-in pattern is written by name, so a later release can fix
 * it. A style with no rules writes an empty list, so importing it over an
 * existing style removes that style's rules. A style written before #196
 * has no `grepRules` key; importing it over an existing style keeps that
 * style's rules.
 *
 * Nested styles (#195) are written the same way, as `"nestedRules":
 * [{"style": "s3", "unit": "marker", "count": 1, "marker": ":", "end":
 * "through"}, {"style": "s4", "unit": "line"}]`, always written, and a
 * file with no `nestedRules` key keeps an overwritten style's rules. The
 * marker is written as the character itself (JSON keeps any character).
 *
 * Import gives every added style a new ID and saves every style in one
 * write, after a dry run that checks names, parents and chains.
 *
 * @since 2.3.5
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Typost_PS_Transfer {

	/** @var string Section id in the file */
	const SECTION_ID = 'paragraphStyles';

	/** @var string Allowed file keys */
	const KEY_PATTERN = '/^[a-z0-9_-]{1,40}$/i';

	/** @var Typost_Paragraph_Styles */
	private $module;

	/**
	 * @param Typost_Paragraph_Styles $module The module instance.
	 */
	public function __construct( $module ) {
		$this->module = $module;
	}

	/**
	 * Add the section to core's export registry.
	 *
	 * @param array[] $sections Registered sections.
	 * @return array[]
	 */
	public function register_section( $sections ) {
		$sections   = is_array( $sections ) ? $sections : array();
		$sections[] = array(
			'id'         => self::SECTION_ID,
			'label'      => __( 'Paragraph styles', 'typost-paragraph-styles' ),
			// Styles are author-facing content, like the REST routes.
			'capability' => 'edit_posts',
			'options'    => array( Typost_Paragraph_Styles::OPTION_KEY ),
			'export'     => array( $this, 'export' ),
			'preview'    => array( $this, 'preview' ),
			'import'     => array( $this, 'import' ),
			'fontKeys'   => array( $this, 'font_keys' ),
			'items'      => array( $this, 'items' ),
			'priority'   => 20,
		);
		return $sections;
	}

	/**
	 * The styles the export UI lists, each with the style it is based on
	 * and the styles it adds to the export (#391).
	 *
	 * @return array[] {id, name, parent, adds: {id, note}[]}
	 */
	public function items() {
		$styles = $this->module->get_styles();
		$by_id  = self::styles_by_id( $styles );
		$out    = array();
		foreach ( $styles as $style ) {
			if ( ! isset( $style['id'], $style['name'] ) ) {
				continue;
			}
			$adds = array();
			foreach ( self::styles_it_adds( $style, $by_id ) as $added ) {
				$adds[] = array(
					'id'   => $added['id'],
					'note' => $added['before'],
				);
			}
			$parent = ! empty( $style['basedOn'] ) && isset( $by_id[ intval( $style['basedOn'] ) ] ) ? intval( $style['basedOn'] ) : 0;
			$out[]  = array(
				'id'     => intval( $style['id'] ),
				'name'   => (string) $style['name'],
				'parent' => $parent,
				'adds'   => $adds,
			);
		}
		usort(
			$out,
			function ( $a, $b ) {
				return strnatcasecmp( $a['name'], $b['name'] );
			}
		);
		return $out;
	}

	// -------------------------------------------------------------------------
	// Export
	// -------------------------------------------------------------------------

	/**
	 * The stored styles by ID.
	 *
	 * @param array[] $styles Stored styles.
	 * @return array<int,array>
	 */
	private static function styles_by_id( $styles ) {
		$by_id = array();
		foreach ( $styles as $style ) {
			if ( isset( $style['id'] ) && is_numeric( $style['id'] ) ) {
				$by_id[ intval( $style['id'] ) ] = $style;
			}
		}
		return $by_id;
	}

	/**
	 * The styles a style adds to an export: the style it is based on
	 * (without it, the style cannot be imported as it looks here), then the
	 * styles its GREP rules (#196) and its nested rules (#195) apply. Each
	 * style is listed once, for the first reason.
	 *
	 * export() and items() both read this list, so the export adds exactly
	 * the styles that the tab names before it (#391). A new kind of link
	 * between styles goes here, with its two sentences.
	 *
	 * @param array            $style A stored style.
	 * @param array<int,array> $by_id styles_by_id().
	 * @return array[] {id: int, before: string (the tab, before the export),
	 *                  after: string (the export's own note)}
	 */
	private static function styles_it_adds( $style, $by_id ) {
		$links = array();
		if ( ! empty( $style['basedOn'] ) ) {
			$links[] = array(
				'ids'    => array( intval( $style['basedOn'] ) ),
				/* translators: 1: name of the style added to the export, 2: name of the style based on it */
				'before' => __( '“%1$s” is added too, because “%2$s” is based on it.', 'typost-paragraph-styles' ),
				/* translators: 1: name of the style added to the export, 2: name of the style based on it */
				'after'  => __( '“%1$s” was added because “%2$s” is based on it.', 'typost-paragraph-styles' ),
			);
		}
		if ( ! empty( $style['grepRules'] ) ) {
			$links[] = array(
				'ids'    => Typost_PS_Grep::target_style_ids( $style['grepRules'] ),
				/* translators: 1: name of the style added to the export, 2: name of the style whose GREP rule applies it */
				'before' => __( '“%1$s” is added too, because a GREP rule of “%2$s” applies it.', 'typost-paragraph-styles' ),
				/* translators: 1: name of the style added to the export, 2: name of the style whose GREP rule applies it */
				'after'  => __( '“%1$s” was added because a GREP rule of “%2$s” applies it.', 'typost-paragraph-styles' ),
			);
		}
		if ( ! empty( $style['nestedRules'] ) ) {
			$links[] = array(
				'ids'    => Typost_PS_Nested::target_style_ids( $style['nestedRules'] ),
				/* translators: 1: name of the style added to the export, 2: name of the style whose nested rule applies it */
				'before' => __( '“%1$s” is added too, because a nested rule of “%2$s” applies it.', 'typost-paragraph-styles' ),
				/* translators: 1: name of the style added to the export, 2: name of the style whose nested rule applies it */
				'after'  => __( '“%1$s” was added because a nested rule of “%2$s” applies it.', 'typost-paragraph-styles' ),
			);
		}

		$out = array();
		foreach ( $links as $link ) {
			foreach ( $link['ids'] as $id ) {
				// A deleted style adds nothing, and neither does the style itself.
				if ( isset( $out[ $id ] ) || ! isset( $by_id[ $id ] ) || intval( $style['id'] ) === $id ) {
					continue;
				}
				$out[ $id ] = array(
					'id'     => $id,
					'before' => sprintf( $link['before'], $by_id[ $id ]['name'], $style['name'] ),
					'after'  => sprintf( $link['after'], $by_id[ $id ]['name'], $style['name'] ),
				);
			}
		}
		return array_values( $out );
	}

	/**
	 * Write the styles, every one or a selection plus the styles that the
	 * selection needs (styles_it_adds()).
	 *
	 * @param Typost_Export_Fonts $fonts Fonts helper.
	 * @param array               $args  {items: int[]} Style IDs; empty = every style.
	 * @return array{data: array, notes: string[]}
	 */
	public function export( $fonts, $args ) {
		$styles = $this->module->get_styles();
		$by_id  = self::styles_by_id( $styles );
		$picked = array();
		if ( ! empty( $args['items'] ) && is_array( $args['items'] ) ) {
			foreach ( $args['items'] as $id ) {
				if ( is_numeric( $id ) && isset( $by_id[ intval( $id ) ] ) ) {
					$picked[ intval( $id ) ] = true;
				}
			}
		} else {
			$picked = array_fill_keys( array_keys( $by_id ), true );
		}

		// Added styles can add others in turn, so this runs until nothing is
		// added. addedItems() in core's assets/js/admin-export.js walks the
		// same lists in the same order for the tab (docs/twins.md, row 47).
		$notes    = array();
		$selected = $picked;
		$queue    = array_keys( $picked );
		while ( ! empty( $queue ) ) {
			$id = array_shift( $queue );
			foreach ( self::styles_it_adds( $by_id[ $id ], $by_id ) as $added ) {
				if ( isset( $selected[ $added['id'] ] ) ) {
					continue;
				}
				$selected[ $added['id'] ] = true;
				$queue[]                  = $added['id'];
				$notes[]                  = $added['after'];
			}
		}

		// Keys in stored order, so a parent saved before its child keeps
		// that order in the file.
		$keys = array();
		foreach ( $styles as $style ) {
			if ( isset( $style['id'] ) && isset( $selected[ intval( $style['id'] ) ] ) ) {
				$keys[ intval( $style['id'] ) ] = 's' . ( count( $keys ) + 1 );
			}
		}

		$out     = array();
		$palette = Typost_Paragraph_Styles::get_color_palette();
		foreach ( $styles as $style ) {
			if ( ! isset( $style['id'] ) || ! isset( $keys[ intval( $style['id'] ) ] ) ) {
				continue;
			}
			$parent_key = ! empty( $style['basedOn'] ) && isset( $keys[ intval( $style['basedOn'] ) ] ) ? $keys[ intval( $style['basedOn'] ) ] : null;
			// A parent that no longer exists resolves to nothing, so the
			// style is written with what it renders: its own values.
			$properties = null === $parent_key
				? Typost_Paragraph_Styles::compact_properties( Typost_Paragraph_Styles::resolve_properties( $style, $styles ) )
				: ( isset( $style['properties'] ) && is_array( $style['properties'] ) ? $style['properties'] : array() );
			$entry      = array(
				'key'        => $keys[ intval( $style['id'] ) ],
				'name'       => (string) $style['name'],
				'basedOn'    => $parent_key,
				'properties' => self::export_fonts( self::export_colors( $properties, $palette ), $fonts, null !== $parent_key ),
			);
			// Always written: plan() reads no key as "keep the existing rules",
			// so an empty list is how Overwrite removes them.
			$entry['grepRules']   = self::export_grep_rules( isset( $style['grepRules'] ) ? $style['grepRules'] : array(), $keys );
			$entry['nestedRules'] = self::export_nested_rules( isset( $style['nestedRules'] ) ? $style['nestedRules'] : array(), $keys );
			$out[]                = $entry;
		}

		return array(
			'data'  => $out,
			'notes' => $notes,
		);
	}

	/** @var string[] Properties that hold a color (#215) */
	const COLOR_KEYS = array( 'textColor', 'textStrokeColor' );

	/**
	 * Write each palette color as `{slug, value}` (#215). A palette slug
	 * means another color, or nothing, on a site with another theme, so the
	 * file also carries the color it is on this site: the palette's color
	 * now when it is a hex color, else the color the style saved with it.
	 * A custom color is written as it is.
	 *
	 * @param array   $properties Style properties.
	 * @param array[] $palette    Typost_Paragraph_Styles::get_color_palette().
	 * @return array
	 */
	private static function export_colors( $properties, $palette ) {
		foreach ( self::COLOR_KEYS as $key ) {
			if ( ! isset( $properties[ $key ] ) ) {
				continue;
			}
			$slug = Typost_Paragraph_Styles::palette_color_slug( $properties[ $key ] );
			if ( '' === $slug ) {
				continue;
			}
			$value = Typost_Paragraph_Styles::palette_color_fallback( $properties[ $key ] );
			foreach ( $palette as $entry ) {
				if ( $entry['slug'] === $slug && '' !== Typost_Paragraph_Styles::normalize_hex_color( $entry['color'] ) ) {
					$value = Typost_Paragraph_Styles::normalize_hex_color( $entry['color'] );
				}
			}
			$properties[ $key ] = '' !== $value
				? array(
					'slug'  => $slug,
					'value' => $value,
				)
				: array( 'slug' => $slug );
		}
		return $properties;
	}

	/**
	 * The palette colors a file's styles use (#215).
	 *
	 * @param array[] $items read_items().
	 * @return array<string,array> Slug => {value: string ('' when the file
	 *                             has none), styles: string[]}.
	 */
	private static function file_palette_colors( $items ) {
		$out = array();
		foreach ( $items as $item ) {
			foreach ( self::COLOR_KEYS as $key ) {
				$color = isset( $item['properties'][ $key ] ) ? $item['properties'][ $key ] : null;
				if ( ! is_array( $color ) || ! isset( $color['slug'] ) || ! is_string( $color['slug'] ) || ! preg_match( '/^[a-z0-9-]{1,100}$/', $color['slug'] ) ) {
					continue;
				}
				$slug = $color['slug'];
				if ( ! isset( $out[ $slug ] ) ) {
					$out[ $slug ] = array(
						'value'  => isset( $color['value'] ) ? Typost_Paragraph_Styles::normalize_hex_color( $color['value'] ) : '',
						'styles' => array(),
					);
				}
				if ( ! in_array( $item['name'], $out[ $slug ]['styles'], true ) ) {
					$out[ $slug ]['styles'][] = $item['name'];
				}
			}
		}
		return $out;
	}

	/**
	 * This site's palette by slug.
	 *
	 * @return array<string,array>
	 */
	private static function palette_by_slug() {
		$out = array();
		foreach ( Typost_Paragraph_Styles::get_color_palette() as $entry ) {
			$out[ $entry['slug'] ] = $entry;
		}
		return $out;
	}

	/**
	 * The import choices for palette colors (#215): `color:{slug}` keys in
	 * the section's choices, 'slug' (keep the palette reference, which
	 * renders the file's color until the theme defines the slug) or 'value'
	 * (store the file's color as a custom color). Only slugs this site's
	 * palette does not have are asked about; a slug it has always keeps
	 * the reference.
	 *
	 * @param mixed $choices Section choices.
	 * @return array<string,string> Slug => 'slug'|'value'.
	 */
	private static function color_choices( $choices ) {
		$out = array();
		foreach ( is_array( $choices ) ? $choices : array() as $key => $choice ) {
			if ( is_string( $key ) && 0 === strpos( $key, 'color:' ) && in_array( $choice, array( 'slug', 'value' ), true ) ) {
				$out[ substr( $key, 6 ) ] = $choice;
			}
		}
		return $out;
	}

	/**
	 * Turn the file's `{slug, value}` colors into stored colors (#215).
	 *
	 * A slug this site's palette has keeps the reference, with this site's
	 * color as the fallback (the file's when this site's is not hex). One it does not have keeps the reference with
	 * the file's color as the fallback, or becomes that color as a custom
	 * color when the author chose so.
	 *
	 * @param array                $properties Properties from the file.
	 * @param array<string,string> $choices    color_choices().
	 * @param array<string,array>  $palette    palette_by_slug().
	 * @return array
	 */
	private static function map_colors( $properties, $choices, $palette ) {
		foreach ( self::COLOR_KEYS as $key ) {
			if ( ! isset( $properties[ $key ] ) || ! is_array( $properties[ $key ] ) ) {
				continue;
			}
			$color = $properties[ $key ];
			$slug  = isset( $color['slug'] ) && is_string( $color['slug'] ) ? $color['slug'] : '';
			$value = isset( $color['value'] ) ? Typost_Paragraph_Styles::normalize_hex_color( $color['value'] ) : '';
			if ( ! preg_match( '/^[a-z0-9-]{1,100}$/', $slug ) ) {
				unset( $properties[ $key ] );
				continue;
			}
			if ( isset( $palette[ $slug ] ) ) {
				// The fallback is this site's color; a palette color that is
				// not hex keeps the file's
				$local              = Typost_Paragraph_Styles::normalize_hex_color( $palette[ $slug ]['color'] );
				$local              = '' !== $local ? $local : $value;
				$properties[ $key ] = 'var:preset|color|' . $slug . ( '' !== $local ? '|' . $local : '' );
			} elseif ( '' !== $value && isset( $choices[ $slug ] ) && 'value' === $choices[ $slug ] ) {
				$properties[ $key ] = $value;
			} else {
				$properties[ $key ] = 'var:preset|color|' . $slug . ( '' !== $value ? '|' . $value : '' );
			}
		}
		return $properties;
	}

	/**
	 * A style's GREP rules with file style keys (#196). A rule whose style
	 * is not in the file (it was deleted) is left out.
	 *
	 * @param mixed $rules Stored rules.
	 * @param array $keys  Style ID => file key.
	 * @return array[]
	 */
	private static function export_grep_rules( $rules, $keys ) {
		$out = array();
		foreach ( is_array( $rules ) ? $rules : array() as $rule ) {
			if ( ! is_array( $rule ) || empty( $rule['styleId'] ) || ! isset( $rule['pattern'], $keys[ intval( $rule['styleId'] ) ] ) ) {
				continue;
			}
			$entry = array( 'pattern' => (string) $rule['pattern'] );
			if ( Typost_PS_Grep::CUSTOM === $rule['pattern'] ) {
				$entry['regex'] = isset( $rule['regex'] ) ? (string) $rule['regex'] : '';
			}
			$entry['style'] = $keys[ intval( $rule['styleId'] ) ];
			$out[]          = $entry;
		}
		return $out;
	}

	/**
	 * A style's nested rules with file style keys (#195). A rule whose
	 * style is not in the file (it was deleted) is left out.
	 *
	 * @param mixed $rules Stored rules.
	 * @param array $keys  Style ID => file key.
	 * @return array[]
	 */
	private static function export_nested_rules( $rules, $keys ) {
		$out = array();
		foreach ( is_array( $rules ) ? $rules : array() as $rule ) {
			if ( ! is_array( $rule ) || empty( $rule['styleId'] ) || ! isset( $rule['unit'], $keys[ intval( $rule['styleId'] ) ] ) ) {
				continue;
			}
			$entry = array( 'style' => $keys[ intval( $rule['styleId'] ) ] );
			foreach ( array( 'unit', 'count', 'marker', 'end' ) as $field ) {
				if ( isset( $rule[ $field ] ) ) {
					$entry[ $field ] = $rule[ $field ];
				}
			}
			$out[] = $entry;
		}
		return $out;
	}

	/**
	 * Replace a style's numeric font ID with its file font key.
	 *
	 * A font that no longer exists (deleted, no replacement) is left out; a
	 * style with a parent writes 0 instead, which keeps it from inheriting
	 * the parent's font.
	 *
	 * @param array               $properties Style properties.
	 * @param Typost_Export_Fonts $fonts      Fonts helper.
	 * @param bool                $has_parent Whether the style has a parent in the file.
	 * @return array|stdClass
	 */
	private static function export_fonts( $properties, $fonts, $has_parent ) {
		if ( array_key_exists( 'fontId', $properties ) ) {
			$key = absint( $properties['fontId'] ) > 0 ? $fonts->key_for_font_id( absint( $properties['fontId'] ) ) : null;
			if ( null !== $key ) {
				$properties['fontId'] = $key;
			} elseif ( $has_parent ) {
				$properties['fontId'] = 0;
			} else {
				unset( $properties['fontId'] );
			}
		}
		// An empty set must stay a JSON object.
		return $properties ? $properties : new stdClass();
	}

	// -------------------------------------------------------------------------
	// Reading the section
	// -------------------------------------------------------------------------

	/**
	 * Read and check the section's data.
	 *
	 * @param mixed $data The file's `sections.paragraphStyles` value.
	 * @return array[]|WP_Error Items in file order: {key, name, basedOn, properties}.
	 */
	public static function read_items( $data ) {
		$invalid = new WP_Error( 'typost_import_invalid_file', __( 'The paragraph styles in this file cannot be read. Nothing was saved.', 'typost-paragraph-styles' ), array( 'status' => 400 ) );
		if ( ! is_array( $data ) || array_values( $data ) !== $data ) {
			return $invalid;
		}
		$items = array();
		foreach ( $data as $raw ) {
			if ( ! is_array( $raw ) || ! isset( $raw['key'] ) || ! is_string( $raw['key'] ) || ! preg_match( self::KEY_PATTERN, $raw['key'] ) || isset( $items[ $raw['key'] ] ) ) {
				return $invalid;
			}
			$name = isset( $raw['name'] ) && is_scalar( $raw['name'] ) ? trim( sanitize_text_field( (string) $raw['name'] ) ) : '';
			if ( '' === $name ) {
				return $invalid;
			}
			$based_on = isset( $raw['basedOn'] ) && '' !== $raw['basedOn'] ? $raw['basedOn'] : null;
			if ( null !== $based_on && ( ! is_string( $based_on ) || $based_on === $raw['key'] ) ) {
				return $invalid;
			}
			$properties = isset( $raw['properties'] ) ? $raw['properties'] : array();
			if ( ! is_array( $properties ) ) {
				return $invalid;
			}
			// GREP rules (#196): null when the file has none (a file written
			// before #196 keeps an overwritten style's own rules)
			$grep_rules = null;
			if ( array_key_exists( 'grepRules', $raw ) ) {
				$grep_rules = $raw['grepRules'];
				if ( ! is_array( $grep_rules ) || array_values( $grep_rules ) !== $grep_rules || count( $grep_rules ) > Typost_PS_Grep::MAX_RULES ) {
					return $invalid;
				}
				foreach ( $grep_rules as $rule ) {
					if ( ! is_array( $rule ) || ! isset( $rule['pattern'], $rule['style'] ) || ! is_string( $rule['pattern'] ) || ! is_string( $rule['style'] ) || $rule['style'] === $raw['key'] ) {
						return $invalid;
					}
					if ( Typost_PS_Grep::CUSTOM === $rule['pattern'] && ( ! isset( $rule['regex'] ) || ! is_string( $rule['regex'] ) ) ) {
						return $invalid;
					}
				}
			}
			// Nested rules (#195): null when the file has none. Each rule
			// gets the checks of Save (a placeholder style stands in for its
			// file key), and one that fails rejects the whole file.
			$nested_rules = null;
			if ( array_key_exists( 'nestedRules', $raw ) ) {
				$file_rules = $raw['nestedRules'];
				if ( ! is_array( $file_rules ) || array_values( $file_rules ) !== $file_rules ) {
					return $invalid;
				}
				$check = array();
				foreach ( $file_rules as $rule ) {
					if ( ! is_array( $rule ) || ! isset( $rule['style'] ) || ! is_string( $rule['style'] ) || $rule['style'] === $raw['key'] ) {
						return $invalid;
					}
					$check[] = array_merge( $rule, array( 'styleId' => 1 ) );
				}
				$nested = Typost_PS_Nested::sanitize_rules( $check, array( 'style_ids' => array( 1 ) ) );
				if ( '' !== $nested['error'] ) {
					return new WP_Error(
						'typost_import_invalid_file',
						$nested['index'] >= 0
							/* translators: 1: style name, 2: rule number, 3: why the rule is rejected */
							? sprintf( __( '“%1$s”, nested rule %2$d: %3$s Nothing was saved.', 'typost-paragraph-styles' ), $name, $nested['index'] + 1, $nested['error'] )
							/* translators: 1: style name, 2: why it cannot be imported */
							: sprintf( __( '“%1$s”: %2$s Nothing was saved.', 'typost-paragraph-styles' ), $name, $nested['error'] ),
						array( 'status' => 400 )
					);
				}
				$nested_rules = array();
				foreach ( $nested['rules'] as $index => $clean ) {
					unset( $clean['styleId'] );
					$nested_rules[] = array_merge( array( 'style' => $file_rules[ $index ]['style'] ), $clean );
				}
			}
			$items[ $raw['key'] ] = array(
				'key'         => $raw['key'],
				'name'        => $name,
				'basedOn'     => $based_on,
				'properties'  => $properties,
				'grepRules'   => $grep_rules,
				'nestedRules' => $nested_rules,
			);
		}
		foreach ( $items as $item ) {
			if ( null !== $item['basedOn'] && ! isset( $items[ $item['basedOn'] ] ) ) {
				return $invalid;
			}
			foreach ( is_array( $item['nestedRules'] ) ? $item['nestedRules'] : array() as $rule ) {
				if ( ! isset( $items[ $rule['style'] ] ) ) {
					return $invalid;
				}
			}
			foreach ( is_array( $item['grepRules'] ) ? $item['grepRules'] : array() as $index => $rule ) {
				if ( ! isset( $items[ $rule['style'] ] ) ) {
					return $invalid;
				}
				// A custom pattern runs on every page render that uses the
				// style, so it gets the same checks as Save, and one that
				// fails rejects the whole file.
				if ( Typost_PS_Grep::CUSTOM === $rule['pattern'] ) {
					$error = Typost_PS_Grep::validate_pattern( $rule['regex'] );
					if ( '' !== $error ) {
						return new WP_Error(
							'typost_import_invalid_file',
							/* translators: 1: style name, 2: rule number, 3: why the pattern is rejected */
							sprintf( __( '“%1$s”, GREP rule %2$d: %3$s Nothing was saved.', 'typost-paragraph-styles' ), $item['name'], $index + 1, $error ),
							array( 'status' => 400 )
						);
					}
				}
			}
		}

		// The chains must be ones the style editor would accept.
		$temp = self::temp_styles( $items );
		foreach ( $temp as $style ) {
			if ( empty( $style['basedOn'] ) ) {
				continue;
			}
			$error = Typost_Paragraph_Styles::based_on_error( $temp, $style['id'], $style['basedOn'] );
			if ( '' !== $error ) {
				return new WP_Error(
					'typost_import_invalid_file',
					/* translators: 1: style name, 2: why it cannot be imported */
					sprintf( __( '“%1$s”: %2$s Nothing was saved.', 'typost-paragraph-styles' ), $style['name'], $error ),
					array( 'status' => 400 )
				);
			}
		}
		return array_values( $items );
	}

	/**
	 * The file's styles as style records with IDs 1..n, so the module's
	 * chain checks and resolution can run on them.
	 *
	 * @param array[] $items Items keyed by file key.
	 * @return array[]
	 */
	private static function temp_styles( $items ) {
		$ids = array();
		foreach ( array_keys( $items ) as $i => $key ) {
			$ids[ $key ] = $i + 1;
		}
		$temp = array();
		foreach ( $items as $key => $item ) {
			$style = array(
				'id'         => $ids[ $key ],
				'name'       => $item['name'],
				'properties' => $item['properties'],
			);
			if ( null !== $item['basedOn'] ) {
				$style['basedOn'] = $ids[ $item['basedOn'] ];
			}
			$temp[ $key ] = $style;
		}
		return $temp;
	}

	/**
	 * File font key => names of the styles that set it.
	 *
	 * @param mixed $data Section data.
	 * @return array<string,string[]>
	 */
	public function font_keys( $data ) {
		$items = self::read_items( $data );
		if ( is_wp_error( $items ) ) {
			return array();
		}
		$out = array();
		foreach ( $items as $item ) {
			if ( isset( $item['properties']['fontId'] ) && is_string( $item['properties']['fontId'] ) && ! ctype_digit( $item['properties']['fontId'] ) ) {
				$out[ $item['properties']['fontId'] ][] = $item['name'];
			}
		}
		return $out;
	}

	// -------------------------------------------------------------------------
	// Preview and import
	// -------------------------------------------------------------------------

	/**
	 * What the import UI shows for each style.
	 *
	 * @param mixed               $data  Section data.
	 * @param Typost_Export_Fonts $fonts Fonts helper (default mapping).
	 * @return array|WP_Error {items: [...], warnings: string[]}
	 */
	public function preview( $data, $fonts ) {
		$items = self::read_items( $data );
		if ( is_wp_error( $items ) ) {
			return $items;
		}
		$styles   = $this->module->get_styles();
		$by_name  = self::styles_by_name( $styles );
		$defaults = self::default_choices( $items, $styles );
		$by_key   = array();
		foreach ( $items as $item ) {
			$by_key[ $item['key'] ] = $item;
		}
		$rows   = array();
		$notes  = array();
		$labels = Typost_PS_Grep::pattern_labels();
		foreach ( $items as $item ) {
			// GREP rules (#196): what each rule applies, and every custom
			// pattern listed on its own, because it runs on each page render
			$grep = array();
			foreach ( is_array( $item['grepRules'] ) ? $item['grepRules'] : array() as $rule ) {
				$target = $by_key[ $rule['style'] ]['name'];
				if ( Typost_PS_Grep::CUSTOM === $rule['pattern'] ) {
					/* translators: %s: a regular expression */
					$pattern_label = sprintf( __( 'Custom (%s)', 'typost-paragraph-styles' ), $rule['regex'] );
					$notes[]       = sprintf(
						/* translators: 1: style name, 2: a regular expression, 3: name of the style applied to its matches */
						__( '“%1$s” has a custom GREP pattern, which runs on every page that uses the style: %2$s (applies “%3$s”).', 'typost-paragraph-styles' ),
						$item['name'],
						$rule['regex'],
						$target
					);
				} else {
					$pattern_label = isset( $labels[ $rule['pattern'] ] ) ? $labels[ $rule['pattern'] ] : $rule['pattern'];
				}
				/* translators: 1: a rule, such as a GREP pattern or a nested rule, 2: the style it applies */
				$grep[] = sprintf( __( '%1$s → %2$s', 'typost-paragraph-styles' ), $pattern_label, $target );
			}
			// Nested rules (#195), in their order
			$nested = array();
			foreach ( is_array( $item['nestedRules'] ) ? $item['nestedRules'] : array() as $rule ) {
				/* translators: 1: a rule, such as a GREP pattern or a nested rule, 2: the style it applies */
				$nested[] = sprintf( __( '%1$s → %2$s', 'typost-paragraph-styles' ), Typost_PS_Nested::rule_label( $rule ), $by_key[ $rule['style'] ]['name'] );
			}

			$lower    = self::lower( $item['name'] );
			$existing = isset( $by_name[ $lower ] ) ? $by_name[ $lower ] : null;
			$affected = array();
			if ( $existing ) {
				foreach ( Typost_Paragraph_Styles::descendant_ids( $styles, intval( $existing['id'] ) ) as $id ) {
					$affected[] = (string) self::find_style( $styles, $id )['name'];
				}
			}
			$rows[] = array(
				'key'           => $item['key'],
				'name'          => $item['name'],
				'basedOn'       => null !== $item['basedOn'] ? $by_key[ $item['basedOn'] ]['name'] : '',
				'basedOnKey'    => null !== $item['basedOn'] ? $item['basedOn'] : '',
				'exists'        => (bool) $existing,
				'existingName'  => $existing ? (string) $existing['name'] : '',
				'action'        => $defaults[ $item['key'] ]['action'],
				'suggestedName' => $defaults[ $item['key'] ]['suggestedName'],
				'affected'      => $affected,
				'grep'          => $grep,
				'nested'        => $nested,
			);
		}

		$plan     = $this->plan( $items, $defaults, $fonts );
		$warnings = is_wp_error( $plan ) ? array( $plan->get_error_message() ) : $plan['warnings'];
		if ( ! empty( $notes ) || self::file_has_grep_rules( $items ) ) {
			if ( ! Typost_Paragraph_Styles::grep_supported() ) {
				$warnings[] = __( 'GREP styles need WordPress 6.9 or later. They are imported, but have no effect on this site until WordPress is updated.', 'typost-paragraph-styles' );
			}
		}
		if ( self::file_has_grep_rules( $items, 'nestedRules' ) && ! Typost_Paragraph_Styles::grep_supported() ) {
			$warnings[] = __( 'Nested styles need WordPress 6.9 or later. They are imported, but have no effect on this site until WordPress is updated.', 'typost-paragraph-styles' );
		}
		return array(
			'items'        => $rows,
			'notes'        => $notes,
			'warnings'     => $warnings,
			// Palette colors this site's palette does not have (#215), in
			// core's generic row form
			'colorRows'    => self::color_rows( $items ),
			'colorHeading' => __( 'Palette colors this theme does not have', 'typost-paragraph-styles' ),
		);
	}

	/**
	 * Whether any style in the file has GREP rules (or nested rules, #195).
	 *
	 * @param array[] $items read_items().
	 * @param string  $field 'grepRules' or 'nestedRules'.
	 * @return bool
	 */
	private static function file_has_grep_rules( $items, $field = 'grepRules' ) {
		foreach ( $items as $item ) {
			if ( ! empty( $item[ $field ] ) ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * One row per palette color the file uses and this site's palette does
	 * not have (#215). Keeping the slug renders the file's color (the
	 * fallback) until the theme defines the slug; using the file's color
	 * stores it as a custom color, so it stays that color with any theme.
	 * A slug with no color in the file has nothing to choose: it is a
	 * warning instead (plan()).
	 *
	 * @param array[] $items read_items().
	 * @return array[] Rows: {key, name, detail, incoming, choices, choice}.
	 */
	private static function color_rows( $items ) {
		$palette = self::palette_by_slug();
		$rows    = array();
		foreach ( self::file_palette_colors( $items ) as $slug => $color ) {
			if ( isset( $palette[ $slug ] ) || '' === $color['value'] ) {
				continue;
			}
			$rows[] = array(
				'key'      => $slug,
				'name'     => $slug,
				/* translators: %s: list of style names */
				'detail'   => sprintf( __( 'Used by: %s', 'typost-paragraph-styles' ), implode( ', ', $color['styles'] ) ),
				'current'  => __( 'Not in the palette', 'typost-paragraph-styles' ),
				'incoming' => $color['value'],
				'choices'  => array(
					array(
						'value' => 'slug',
						/* translators: %s: palette color slug */
						'label' => sprintf( __( 'Keep the palette color “%s” (shows the file’s color until the theme has it)', 'typost-paragraph-styles' ), $slug ),
					),
					array(
						'value' => 'value',
						/* translators: %s: hex color */
						'label' => sprintf( __( 'Use the color from the file (%s) as a custom color', 'typost-paragraph-styles' ), $color['value'] ),
					),
				),
				'choice'   => 'slug',
			);
		}
		return $rows;
	}

	/**
	 * The choice each style starts with, used by the preview and by an
	 * import that sends no choice for a style.
	 *
	 * A name that exists on this site starts as skip; a name an earlier
	 * style in the file already uses starts as a rename, so the defaults
	 * always import cleanly; anything else is added. A skipped or renamed
	 * style gets a free name to offer for a rename; an added style offers
	 * its own name.
	 *
	 * Suggestions avoid every name in the file, not only the ones before
	 * them, so a later style whose own name is free still starts as add
	 * ("Body", "Body", "Body (2)" gives add, rename to "Body (3)", add).
	 *
	 * @param array[] $items  read_items().
	 * @param array[] $styles The styles on this site.
	 * @return array<string,array> File key => {action, name?, suggestedName}.
	 */
	private static function default_choices( $items, $styles ) {
		$by_name = self::styles_by_name( $styles );
		$taken   = array_fill_keys( array_keys( $by_name ), true );
		foreach ( $items as $item ) {
			$taken[ self::lower( $item['name'] ) ] = true;
		}
		$in_file = array();
		$out     = array();
		foreach ( $items as $item ) {
			$lower = self::lower( $item['name'] );
			if ( isset( $by_name[ $lower ] ) || isset( $in_file[ $lower ] ) ) {
				$suggested                          = self::unique_name( $item['name'], $taken );
				$taken[ self::lower( $suggested ) ] = true;
				$out[ $item['key'] ]                = isset( $by_name[ $lower ] )
					? array( 'action' => 'skip' )
					: array(
						'action' => 'rename',
						'name'   => $suggested,
					);
			} else {
				$suggested           = $item['name'];
				$out[ $item['key'] ] = array( 'action' => 'add' );
			}
			$out[ $item['key'] ]['suggestedName'] = $suggested;
			$in_file[ $lower ]                    = true;
		}
		return $out;
	}

	/**
	 * Import the styles with the author's choices.
	 *
	 * @param mixed               $data    Section data.
	 * @param mixed               $choices File key => {action: add|skip|rename|overwrite, name?}.
	 * @param Typost_Export_Fonts $fonts   Fonts helper.
	 * @param bool                $dry_run Check only.
	 * @return array|WP_Error {added, renamed: [{from, to}], overwritten, skipped, warnings}
	 */
	public function import( $data, $choices, $fonts, $dry_run ) {
		$items = self::read_items( $data );
		if ( is_wp_error( $items ) ) {
			return $items;
		}
		$choices = ( is_array( $choices ) ? $choices : array() ) + self::default_choices( $items, $this->module->get_styles() );
		$plan    = $this->plan( $items, $choices, $fonts );
		if ( is_wp_error( $plan ) || $dry_run ) {
			return $plan;
		}
		$this->module->save_imported_styles( $plan['styles'], $plan['nextId'] );
		unset( $plan['styles'], $plan['nextId'] );
		return $plan;
	}

	/**
	 * Work out the styles after an import, without saving.
	 *
	 * Styles are placed parents first. Each choice:
	 * - add: a new style with a new ID (the name must be free);
	 * - rename: the same with the name the author gave;
	 * - overwrite: the style with the same name takes the file's values and
	 *   parent, and keeps its ID, name and legacy ID, so content using it
	 *   restyles;
	 * - skip: nothing changes. A style skipped because one with its name
	 *   exists stands in for it, so its children are based on the style on
	 *   this site; one skipped with no such style leaves its children
	 *   standalone, with the values they had in the file.
	 *
	 * Every value goes through the same sanitizing as the REST create route,
	 * and a child stores only what differs from its parent here.
	 *
	 * @param array[]             $items   read_items().
	 * @param array               $choices File key => choice.
	 * @param Typost_Export_Fonts $fonts   Fonts helper.
	 * @return array|WP_Error
	 */
	private function plan( $items, $choices, $fonts ) {
		$palette         = self::palette_by_slug();
		$color_choices   = self::color_choices( $choices );
		$file_colors     = self::file_palette_colors( $items );
		$items           = array_map(
			function ( $item ) use ( $color_choices, $palette ) {
				$item['properties'] = self::map_colors( $item['properties'], $color_choices, $palette );
				return $item;
			},
			$items
		);
		$existing_styles = $this->module->get_styles();
		$working         = array_values( $existing_styles );
		$by_name         = self::styles_by_name( $working );
		$by_key          = array();
		foreach ( $items as $item ) {
			$by_key[ $item['key'] ] = $item;
		}

		// Past every ID in use, a deleted style's that a style replaces
		// included (#203): text can still carry it
		$next = max( intval( get_option( Typost_Paragraph_Styles::COUNTER_KEY, 1 ) ), Typost_Paragraph_Styles::highest_used_id( $working ) + 1 );

		// What each style looks like in the file, for children whose parent
		// is not imported and for the "looks different" warning.
		$temp      = self::temp_styles( $by_key );
		$file_look = array();
		foreach ( $temp as $key => $style ) {
			$file_look[ $key ] = self::map_fonts( Typost_Paragraph_Styles::compact_properties( Typost_Paragraph_Styles::resolve_properties( $style, $temp ) ), $fonts );
		}

		$key_to_id      = array();
		$stands_in      = array(); // File key => true when an existing style stands in for it.
		$result         = array(
			'added'       => array(),
			'renamed'     => array(),
			'overwritten' => array(),
			'skipped'     => array(),
			'warnings'    => array(),
		);
		$imported_keys  = array();
		$overwrite_ids  = array();
		foreach ( self::parents_first( $by_key ) as $key ) {
			$item     = $by_key[ $key ];
			$lower    = self::lower( $item['name'] );
			$existing = isset( $by_name[ $lower ] ) ? $by_name[ $lower ] : null;
			$choice   = isset( $choices[ $key ] ) && is_array( $choices[ $key ] ) ? $choices[ $key ] : array();
			$action   = isset( $choice['action'] ) ? (string) $choice['action'] : '';

			if ( 'skip' === $action ) {
				$key_to_id[ $key ] = $existing ? intval( $existing['id'] ) : 0;
				if ( $existing ) {
					$stands_in[ $key ] = true;
				}
				$result['skipped'][] = $item['name'];
				continue;
			}

			if ( 'overwrite' === $action ) {
				if ( ! $existing ) {
					return self::choice_error( $item['name'], __( 'There is no style with this name to overwrite.', 'typost-paragraph-styles' ) );
				}
				if ( isset( $overwrite_ids[ intval( $existing['id'] ) ] ) ) {
					return self::choice_error( $item['name'], __( 'Another style in the file already overwrites this style.', 'typost-paragraph-styles' ) );
				}
				$overwrite_ids[ intval( $existing['id'] ) ] = true;
				$id   = intval( $existing['id'] );
				$name = (string) $existing['name'];
			} elseif ( 'add' === $action || 'rename' === $action ) {
				$name = 'rename' === $action && isset( $choice['name'] ) && is_scalar( $choice['name'] ) ? trim( sanitize_text_field( (string) $choice['name'] ) ) : $item['name'];
				if ( '' === $name ) {
					return self::choice_error( $item['name'], __( 'Style name is required.', 'typost-paragraph-styles' ) );
				}
				if ( isset( $by_name[ self::lower( $name ) ] ) ) {
					return self::choice_error(
						$item['name'],
						/* translators: %s: style name */
						sprintf( __( 'A style named “%s” already exists. Skip this style, add it with a new name, or overwrite the style on this site.', 'typost-paragraph-styles' ), $name )
					);
				}
				$id = $next++;
			} else {
				return self::choice_error( $item['name'], __( 'The choice for this style is not valid.', 'typost-paragraph-styles' ) );
			}

			$parent_id = null !== $item['basedOn'] && ! empty( $key_to_id[ $item['basedOn'] ] ) ? $key_to_id[ $item['basedOn'] ] : 0;
			if ( $parent_id ) {
				$properties = $this->module->sanitize_style_properties( self::map_fonts( $item['properties'], $fonts ), true );
				$parent     = self::find_style( $working, $parent_id );
				$properties = Typost_Paragraph_Styles::drop_inherited_properties( $properties, Typost_Paragraph_Styles::resolve_properties( $parent, $working ) );
			} else {
				// No parent here: the style keeps the look it had in the file.
				$source     = null !== $item['basedOn'] ? $file_look[ $key ] : self::map_fonts( $item['properties'], $fonts );
				$properties = $this->module->sanitize_style_properties( $source, false );
				if ( isset( $properties['fontId'] ) && 0 === $properties['fontId'] ) {
					unset( $properties['fontId'] );
				}
			}

			if ( 'overwrite' === $action ) {
				foreach ( $working as $i => $style ) {
					if ( intval( $style['id'] ) === $id ) {
						$working[ $i ]['properties'] = $properties;
						$working[ $i ]['modified']   = current_time( 'Y-m-d' );
						if ( $parent_id ) {
							$working[ $i ]['basedOn'] = $parent_id;
						} else {
							unset( $working[ $i ]['basedOn'] );
						}
					}
				}
				$result['overwritten'][] = $name;
			} else {
				$record = array(
					'id'         => $id,
					'name'       => $name,
					'created'    => current_time( 'Y-m-d' ),
					'modified'   => current_time( 'Y-m-d' ),
					'properties' => $properties,
				);
				if ( $parent_id ) {
					$record['basedOn'] = $parent_id;
				}
				$working[]                        = $record;
				$by_name[ self::lower( $name ) ] = $record;
				if ( 'rename' === $action ) {
					$result['renamed'][] = array(
						'from' => $item['name'],
						'to'   => $name,
					);
				} else {
					$result['added'][] = $name;
				}
			}
			$key_to_id[ $key ]     = $id;
			$imported_keys[ $key ] = $name;
		}

		// An overwrite can link existing styles into a loop or a chain that
		// is too long; check the chain of every style the import adds or
		// changes, as the style editor would (based_on_error() also counts
		// the styles below an overwritten one). Only these: a broken chain
		// already stored on this site must not block an import that does
		// not touch it.
		foreach ( array_keys( $imported_keys ) as $key ) {
			$style = self::find_style( $working, $key_to_id[ $key ] );
			if ( empty( $style['basedOn'] ) ) {
				continue;
			}
			$error = Typost_Paragraph_Styles::based_on_error( $working, intval( $style['id'] ), intval( $style['basedOn'] ) );
			if ( '' !== $error ) {
				return self::choice_error( (string) $style['name'], $error );
			}
		}

		// GREP rules (#196), once every style has its ID: each rule's style
		// is the imported style, or the style on this site that stands in
		// for a skipped one. A rule whose style is not imported is left out.
		$built_in = Typost_PS_Grep::built_in_patterns();
		foreach ( $imported_keys as $key => $name ) {
			$file_rules = $by_key[ $key ]['grepRules'];
			if ( null === $file_rules ) {
				continue;
			}
			$own_id = $key_to_id[ $key ];
			$rules  = array();
			foreach ( $file_rules as $index => $rule ) {
				if ( Typost_PS_Grep::CUSTOM !== $rule['pattern'] && ! isset( $built_in[ $rule['pattern'] ] ) ) {
					$result['warnings'][] = sprintf(
						/* translators: 1: style name, 2: rule number, 3: pattern name from the file */
						__( '“%1$s”, GREP rule %2$d: this site does not know the pattern “%3$s”, so the rule is left out.', 'typost-paragraph-styles' ),
						$name,
						$index + 1,
						$rule['pattern']
					);
					continue;
				}
				$target_id = ! empty( $key_to_id[ $rule['style'] ] ) ? intval( $key_to_id[ $rule['style'] ] ) : 0;
				if ( ! $target_id || $target_id === $own_id ) {
					$result['warnings'][] = sprintf(
						/* translators: 1: style name, 2: rule number, 3: name of the style the rule applies */
						__( '“%1$s”, GREP rule %2$d: “%3$s” is not imported, so the rule is left out.', 'typost-paragraph-styles' ),
						$name,
						$index + 1,
						$by_key[ $rule['style'] ]['name']
					);
					continue;
				}
				$clean = array(
					'pattern' => $rule['pattern'],
					'styleId' => $target_id,
				);
				if ( Typost_PS_Grep::CUSTOM === $rule['pattern'] ) {
					$clean['regex'] = $rule['regex'];
				}
				$rules[] = $clean;
			}
			foreach ( $working as $i => $style ) {
				if ( intval( $style['id'] ) === $own_id ) {
					if ( empty( $rules ) ) {
						unset( $working[ $i ]['grepRules'] );
					} else {
						$working[ $i ]['grepRules'] = $rules;
					}
				}
			}
		}

		// Nested rules (#195), the same way. A rule left out moves the
		// rules after it to where it started, which the warning says.
		foreach ( $imported_keys as $key => $name ) {
			$file_rules = isset( $by_key[ $key ]['nestedRules'] ) ? $by_key[ $key ]['nestedRules'] : null;
			if ( null === $file_rules ) {
				continue;
			}
			$own_id = $key_to_id[ $key ];
			$rules  = array();
			foreach ( $file_rules as $index => $rule ) {
				$target_id = ! empty( $key_to_id[ $rule['style'] ] ) ? intval( $key_to_id[ $rule['style'] ] ) : 0;
				if ( ! $target_id || $target_id === $own_id ) {
					$result['warnings'][] = sprintf(
						/* translators: 1: style name, 2: rule number, 3: name of the style the rule applies */
						__( '“%1$s”, nested rule %2$d: “%3$s” is not imported, so the rule is left out and the rules after it start earlier.', 'typost-paragraph-styles' ),
						$name,
						$index + 1,
						$by_key[ $rule['style'] ]['name']
					);
					continue;
				}
				$clean            = $rule;
				unset( $clean['style'] );
				$rules[] = array_merge( array( 'styleId' => $target_id ), $clean );
			}
			foreach ( $working as $i => $style ) {
				if ( intval( $style['id'] ) === $own_id ) {
					if ( empty( $rules ) ) {
						unset( $working[ $i ]['nestedRules'] );
					} else {
						$working[ $i ]['nestedRules'] = $rules;
					}
				}
			}
		}

		foreach ( $imported_keys as $key => $name ) {
			$record = self::find_style( $working, $key_to_id[ $key ] );
			$look   = Typost_Paragraph_Styles::resolve_properties( $record, $working );
			$parent = $by_key[ $key ]['basedOn'];
			if ( null !== $parent && isset( $stands_in[ $parent ] ) && ! self::same_look( $look, $file_look[ $key ] ) ) {
				$result['warnings'][] = sprintf(
					/* translators: 1: imported style name, 2: name of the style on this site it is based on */
					__( '“%1$s” is based on “%2$s” on this site, which is not the same as in the file, so “%1$s” looks different from the file.', 'typost-paragraph-styles' ),
					$name,
					$by_key[ $parent ]['name']
				);
			}
			$result['warnings'] = array_merge( $result['warnings'], self::font_support_warnings( $name, $look, $fonts ) );
		}

		$result['warnings'] = array_merge( $result['warnings'], self::palette_warnings( $file_colors, $palette, $color_choices, $imported_keys, $by_key ) );

		$result['styles'] = $working;
		$result['nextId'] = $next;
		return $result;
	}

	/**
	 * Warnings for palette colors (#215): a slug this site's palette has
	 * with another color than in the file (the style follows this site's
	 * palette), and a slug it does not have that the file gives no color
	 * for (the style shows the inherited text color until the theme defines
	 * it). Only for styles the import writes.
	 *
	 * @param array<string,array>  $file_colors   file_palette_colors().
	 * @param array<string,array>  $palette       palette_by_slug().
	 * @param array<string,string> $color_choices color_choices().
	 * @param array<string,string> $imported_keys File key => name of each style written.
	 * @param array[]              $by_key        Items by file key.
	 * @return string[]
	 */
	private static function palette_warnings( $file_colors, $palette, $color_choices, $imported_keys, $by_key ) {
		$written = array();
		foreach ( array_keys( $imported_keys ) as $key ) {
			$written[ $by_key[ $key ]['name'] ] = $imported_keys[ $key ];
		}
		$warnings = array();
		foreach ( $file_colors as $slug => $color ) {
			$names = array();
			foreach ( $color['styles'] as $file_name ) {
				if ( isset( $written[ $file_name ] ) ) {
					$names[] = $written[ $file_name ];
				}
			}
			if ( empty( $names ) ) {
				continue;
			}
			if ( isset( $palette[ $slug ] ) ) {
				$local = Typost_Paragraph_Styles::normalize_hex_color( $palette[ $slug ]['color'] );
				if ( '' !== $color['value'] && $local !== $color['value'] ) {
					$warnings[] = sprintf(
						/* translators: 1: palette color name, 2: its slug, 3: its color on this site, 4: its color in the file, 5: list of style names */
						__( 'The palette color %1$s (%2$s) is %3$s on this site and %4$s in the file. These styles follow this site’s palette: %5$s.', 'typost-paragraph-styles' ),
						$palette[ $slug ]['name'],
						$slug,
						$palette[ $slug ]['color'],
						$color['value'],
						implode( ', ', $names )
					);
				}
			} elseif ( '' === $color['value'] ) {
				$warnings[] = sprintf(
					/* translators: 1: palette color slug, 2: list of style names */
					__( 'The palette color “%1$s” is not in this theme’s palette, and the file has no color for it. These styles show the surrounding text color, or the browser’s default text color for outline-only text, until the theme defines it: %2$s.', 'typost-paragraph-styles' ),
					$slug,
					implode( ', ', $names )
				);
			}
		}
		return $warnings;
	}

	/**
	 * Warnings for features hidden in the style's font and axes the font
	 * does not define.
	 *
	 * @param string              $name  Style name.
	 * @param array               $look  Resolved properties.
	 * @param Typost_Export_Fonts $fonts Fonts helper.
	 * @return string[]
	 */
	private static function font_support_warnings( $name, $look, $fonts ) {
		$font_id = isset( $look['fontId'] ) ? absint( $look['fontId'] ) : 0;
		if ( 0 === $font_id ) {
			return array();
		}
		$warnings  = array();
		$font_name = $fonts->font_name( $font_id );
		$features  = isset( $look['features'] ) && is_array( $look['features'] ) ? array_map( 'strval', $look['features'] ) : array();
		$hidden    = array_values( array_intersect( $features, $fonts->hidden_features( $font_id ) ) );
		if ( $hidden ) {
			$warnings[] = sprintf(
				/* translators: 1: style name, 2: list of OpenType feature codes, 3: font name */
				__( '“%1$s” uses OpenType features that are hidden for %3$s in Feature Visibility, so the font may not have them: %2$s.', 'typost-paragraph-styles' ),
				$name,
				implode( ', ', $hidden ),
				$font_name
			);
		}
		$settings = isset( $look['fontVariationSettings'] ) ? (string) $look['fontVariationSettings'] : '';
		if ( '' !== $settings && preg_match_all( '/["\']([A-Za-z0-9 ]{4})["\']/', $settings, $m ) ) {
			$defined = $fonts->axis_tags( $font_id );
			if ( null !== $defined ) {
				$missing = array_values( array_diff( array_unique( $m[1] ), $defined ) );
				if ( $missing ) {
					$warnings[] = sprintf(
						/* translators: 1: style name, 2: list of variable font axis tags, 3: font name */
						__( '“%1$s” sets variable font axes that are not defined for %3$s, so the font may not have them: %2$s.', 'typost-paragraph-styles' ),
						$name,
						implode( ', ', $missing ),
						$font_name
					);
				}
			}
		}
		return $warnings;
	}

	/**
	 * Replace a file font key with the local font ID (0 = not on this site).
	 *
	 * A number is a font ID of the source site, which means nothing here,
	 * so it counts as not found too.
	 *
	 * @param array               $properties Properties from the file.
	 * @param Typost_Export_Fonts $fonts      Fonts helper.
	 * @return array
	 */
	private static function map_fonts( $properties, $fonts ) {
		if ( array_key_exists( 'fontId', $properties ) ) {
			$value                = $properties['fontId'];
			$properties['fontId'] = is_string( $value ) && '' !== $value && ! ctype_digit( $value ) ? $fonts->import_font_id( $value ) : 0;
		}
		return $properties;
	}

	/**
	 * Whether two resolved property sets render the same.
	 *
	 * @param array $a Properties.
	 * @param array $b Properties.
	 * @return bool
	 */
	private static function same_look( $a, $b ) {
		return array() === Typost_Paragraph_Styles::drop_inherited_properties( $a, $b )
			&& array() === Typost_Paragraph_Styles::drop_inherited_properties( $b, $a );
	}

	/**
	 * File keys ordered so every parent comes before its children.
	 *
	 * read_items() already rejected loops, so this always finishes.
	 *
	 * @param array[] $by_key Items keyed by file key.
	 * @return string[]
	 */
	private static function parents_first( $by_key ) {
		$order = array();
		$done  = array();
		$visit = function ( $key ) use ( &$visit, &$order, &$done, $by_key ) {
			if ( isset( $done[ $key ] ) ) {
				return;
			}
			$done[ $key ] = true;
			if ( null !== $by_key[ $key ]['basedOn'] ) {
				$visit( $by_key[ $key ]['basedOn'] );
			}
			$order[] = $key;
		};
		foreach ( array_keys( $by_key ) as $key ) {
			$visit( $key );
		}
		return $order;
	}

	/**
	 * Styles keyed by lowercased name (the first one wins).
	 *
	 * @param array[] $styles Styles.
	 * @return array<string,array>
	 */
	private static function styles_by_name( $styles ) {
		$out = array();
		foreach ( $styles as $style ) {
			if ( isset( $style['name'] ) ) {
				$lower = self::lower( $style['name'] );
				if ( ! isset( $out[ $lower ] ) ) {
					$out[ $lower ] = $style;
				}
			}
		}
		return $out;
	}

	/**
	 * A name that is free, "Name (2)", "Name (3)", ... when it is taken.
	 *
	 * @param string             $name  Name.
	 * @param array<string,bool> $taken Lowercased names in use.
	 * @return string
	 */
	public static function unique_name( $name, $taken ) {
		if ( ! isset( $taken[ self::lower( $name ) ] ) ) {
			return $name;
		}
		for ( $n = 2; ; $n++ ) {
			$candidate = $name . ' (' . $n . ')';
			if ( ! isset( $taken[ self::lower( $candidate ) ] ) ) {
				return $candidate;
			}
		}
	}

	/**
	 * A style by ID.
	 *
	 * @param array[] $styles Styles.
	 * @param int     $id     Style ID.
	 * @return array
	 */
	private static function find_style( $styles, $id ) {
		foreach ( $styles as $style ) {
			if ( isset( $style['id'] ) && intval( $style['id'] ) === intval( $id ) ) {
				return $style;
			}
		}
		return array();
	}

	/**
	 * A name in the form name comparisons use.
	 *
	 * @param string $name Name.
	 * @return string
	 */
	private static function lower( $name ) {
		$name = trim( (string) $name );
		return function_exists( 'mb_strtolower' ) ? mb_strtolower( $name, 'UTF-8' ) : strtolower( $name );
	}

	/**
	 * A 400 that names the style a choice failed for.
	 *
	 * @param string $name    Style name.
	 * @param string $message Reason.
	 * @return WP_Error
	 */
	private static function choice_error( $name, $message ) {
		return new WP_Error(
			'typost_import_style_choice',
			/* translators: 1: style name, 2: why it cannot be imported */
			sprintf( __( '“%1$s”: %2$s Nothing was saved.', 'typost-paragraph-styles' ), $name, $message ),
			array( 'status' => 400 )
		);
	}
}
